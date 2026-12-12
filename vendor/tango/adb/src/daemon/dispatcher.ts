import { PromiseResolver, delay } from "@yume-chan/async";
import {
    getUint32LittleEndian,
    setUint32LittleEndian,
} from "@yume-chan/no-data-view";
import type {
    ReadableWritablePair,
    WritableStreamDefaultController,
    WritableStreamDefaultWriter,
} from "@yume-chan/stream-extra";
import {
    AbortController,
    Consumable,
    WritableStream,
} from "@yume-chan/stream-extra";
import { EmptyUint8Array, decodeUtf8, encodeUtf8 } from "@yume-chan/struct";

import type { AdbIncomingSocketHandler, AdbSocket, Closeable } from "../adb.js";

import type { AdbPacketData, AdbPacketInit } from "./packet.js";
import { AdbCommand, calculateChecksum } from "./packet.js";
import { AdbDaemonSocketController } from "./socket.js";

export interface AdbPacketDispatcherOptions {
    /**
     * From Android 9.0, ADB stopped checking the checksum in packet header to improve performance.
     *
     * The value should be inferred from the device's ADB protocol version.
     */
    calculateChecksum: boolean;

    /**
     * Before Android 9.0, ADB uses `char*` to parse service strings,
     * thus requires a null character to terminate.
     *
     * The value should be inferred from the device's ADB protocol version.
     * Usually it should have the same value as `calculateChecksum`, since they both changed
     * in Android 9.0.
     */
    appendNullToServiceString: boolean;

    maxPayloadSize: number;

    /**
     * Whether to keep the `connection` open (don't call `writable.close` and `readable.cancel`)
     * when `AdbPacketDispatcher.close` is called.
     *
     * @default false
     */
    preserveConnection?: boolean | undefined;

    /**
     * The number of bytes the device can send before receiving an ack packet.
     * Using delayed ack can improve the throughput,
     * especially when the device is connected over Wi-Fi (so the latency is higher).
     *
     * This must be the negotiated value between the client and device. If the device enabled
     * delayed ack but the client didn't, the device will throw an error when the client sends
     * the first `WRTE` packet. And vice versa.
     */
    initialDelayedAckBytes: number;

    /**
     * When set, the dispatcher will throw an error when
     * one of the socket readable stalls for this amount of milliseconds.
     *
     * Because ADB is a multiplexed protocol, blocking one socket will also block all other sockets.
     * It's important to always read from all sockets to prevent stalling.
     *
     * This option is helpful to detect bugs in the client code.
     *
     * @default false
     */
    readTimeLimit?: number | undefined;
}

interface PendingOpen {
    service: string;
    result: PromiseResolver<AdbSocket>;
    sent: boolean;
    socket?: AdbSocket;
}

/**
 * The dispatcher is the "dumb" part of the connection handling logic.
 *
 * Except some options to change some minor behaviors,
 * its only job is forwarding packets between authenticated underlying streams
 * and abstracted socket objects.
 *
 * The `Adb` class is responsible for doing the authentication,
 * negotiating the options, and has shortcuts to high-level services.
 */
export class AdbPacketDispatcher implements Closeable {
    // ADB socket id starts from 1
    // (0 means open failed)
    #nextId = 1;
    readonly #pending = new Map<number, PendingOpen>();
    /**
     * Socket local ID to the socket controller.
     */
    readonly #sockets = new Map<number, AdbDaemonSocketController>();

    readonly #writer: WritableStreamDefaultWriter<Consumable<AdbPacketInit>>;

    readonly options: AdbPacketDispatcherOptions;

    #closed = false;
    #closing: Promise<void> | undefined;
    readonly #disconnected = new PromiseResolver<void>();
    get disconnected() {
        return this.#disconnected.promise;
    }

    readonly #incomingSocketHandlers = new Map<
        string,
        AdbIncomingSocketHandler
    >();
    readonly #readAbortController = new AbortController();

    constructor(
        connection: ReadableWritablePair<
            AdbPacketData,
            Consumable<AdbPacketInit>
        >,
        options: AdbPacketDispatcherOptions,
    ) {
        this.options = options;
        // Don't allow negative values in dispatcher
        if (this.options.initialDelayedAckBytes < 0) {
            this.options.initialDelayedAckBytes = 0;
        }

        connection.readable
            .pipeTo(
                new WritableStream<AdbPacketData>({
                    write: async (
                        packet: AdbPacketData,
                        controller: WritableStreamDefaultController,
                    ) => {
                        switch (packet.command) {
                            case AdbCommand.Close:
                                // A CLSE reply can queue behind a pending USB OUT.
                                // Keep reading other sockets and transport EOF.
                                this.#handleClose(packet).catch((e) => {
                                    controller.error(e);
                                });
                                break;
                            case AdbCommand.Okay:
                                await this.#handleOkay(packet);
                                break;
                            case AdbCommand.Open:
                                await this.#handleOpen(packet);
                                break;
                            case AdbCommand.Write:
                                // Don't await - let each socket handle its own backpressure
                                // without blocking other sockets' packet processing.
                                // Fatal errors are propagated via WritableStream's controller.
                                this.#handleWrite(packet).catch((e) => {
                                    controller.error(e);
                                });
                                break;
                            default:
                                // Junk data may only appear in the authentication phase,
                                // since the dispatcher only works after authentication,
                                // all packets should have a valid command.
                                // (although it's possible that Adb added new commands in the future)
                                throw new Error(
                                    `Unknown command: ${packet.command.toString(
                                        16,
                                    )}`,
                                );
                        }
                    },
                }),
                {
                    preventCancel: options.preserveConnection ?? false,
                    signal: this.#readAbortController.signal,
                },
            )
            .then(
                () => {
                    this.#dispose();
                },
                (e) => {
                    this.#dispose(this.#closed ? undefined : e);
                },
            );

        this.#writer = connection.writable.getWriter();
        void this.#writer.closed.catch((error) => {
            if (this.#closed) return;
            this.#dispose(error);
            this.#readAbortController.abort();
        });
    }

    async #handleClose(packet: AdbPacketData) {
        // If the socket is still pending
        const pending = this.#pending.get(packet.arg1);
        if (packet.arg0 === 0 && pending && !pending.socket) {
            // Device failed to create the socket
            // (unknown service string, failed to execute command, etc.)
            // it doesn't break the connection,
            // so only reject the socket creation promise,
            // don't throw an error here.
            this.#pending.delete(packet.arg1);
            pending.result.reject(new Error("Socket open failed"));
            return;
        }

        // From https://android.googlesource.com/platform/packages/modules/adb/+/65d18e2c1cc48b585811954892311b28a4c3d188/adb.cpp#459
        /* According to protocol.txt, p->msg.arg0 might be 0 to indicate
         * a failed OPEN only. However, due to a bug in previous ADB
         * versions, CLOSE(0, remote-id, "") was also used for normal
         * CLOSE() operations.
         */

        // Ignore `arg0` and search for the socket
        const socket = this.#sockets.get(packet.arg1);
        if (socket) {
            this.#sockets.delete(packet.arg1);
            const reply = socket.close(true);
            // close(true) starts draining already received WRTE packets
            // synchronously. The peer has closed even if our reply stalls.
            socket.dispose();
            return reply;
        }

        // TODO: adb: is double closing an socket a catastrophic error?
        // If the client sends two `CLSE` packets for one socket,
        // the device may also respond with two `CLSE` packets.
    }

    async #handleOkay(packet: AdbPacketData) {
        let ackBytes: number;
        if (this.options.initialDelayedAckBytes !== 0) {
            if (packet.payload.length !== 4) {
                throw new Error(
                    "Invalid OKAY packet. Payload size should be 4",
                );
            }
            ackBytes = getUint32LittleEndian(packet.payload, 0);
        } else {
            if (packet.payload.length !== 0) {
                throw new Error(
                    "Invalid OKAY packet. Payload size should be 0",
                );
            }
            ackBytes = Infinity;
        }

        const pending = this.#pending.get(packet.arg1);
        if (pending && !pending.socket) {
            // USB IN and OUT complete independently. Register synchronously
            // so the very next WRTE (or CLSE) can find this socket.
            const controller = new AdbDaemonSocketController({
                dispatcher: this,
                localId: packet.arg1,
                remoteId: packet.arg0,
                localCreated: true,
                service: pending.service,
                availableWriteBytes: ackBytes,
            });
            this.#sockets.set(packet.arg1, controller);
            pending.socket = controller.socket;
            if (pending.sent) pending.result.resolve(pending.socket);
            return;
        }

        const socket = this.#sockets.get(packet.arg1);
        if (socket) {
            // When delayed ack is enabled, `ackBytes` is a positive number represents
            // how many bytes the device has received from this socket.
            // When delayed ack is disabled, `ackBytes` is always `Infinity` represents
            // the device has received last `WRTE` packet from the socket.
            socket.ack(ackBytes);
            return;
        }

        // Maybe the device is responding to a packet of last connection
        // Tell the device to close the socket
        await this.sendPacket(
            AdbCommand.Close,
            packet.arg1,
            packet.arg0,
            EmptyUint8Array,
        );
    }

    #sendOkay(localId: number, remoteId: number, ackBytes: number) {
        let payload: Uint8Array;
        if (this.options.initialDelayedAckBytes !== 0) {
            // TODO: try reusing this buffer to reduce memory allocation
            // However, that requires blocking reentrance of `sendOkay`, which might be more expensive
            payload = new Uint8Array(4);
            setUint32LittleEndian(payload, 0, ackBytes);
        } else {
            payload = EmptyUint8Array;
        }

        return this.sendPacket(AdbCommand.Okay, localId, remoteId, payload);
    }

    async #handleOpen(packet: AdbPacketData) {
        const localId = this.#nextId++;

        const remoteId = packet.arg0;
        let availableWriteBytes = packet.arg1;
        let service = decodeUtf8(packet.payload);
        // ADB Daemon still adds a null character to the service string
        if (service.endsWith("\0")) {
            service = service.substring(0, service.length - 1);
        }

        // Check remote delayed ack enablement is consistent with local
        if (this.options.initialDelayedAckBytes === 0) {
            if (availableWriteBytes !== 0) {
                throw new Error("Invalid OPEN packet. arg1 should be 0");
            }
            availableWriteBytes = Infinity;
        } else {
            if (availableWriteBytes === 0) {
                throw new Error(
                    "Invalid OPEN packet. arg1 should be greater than 0",
                );
            }
        }

        const handler = this.#incomingSocketHandlers.get(service);
        if (!handler) {
            await this.sendPacket(
                AdbCommand.Close,
                0,
                remoteId,
                EmptyUint8Array,
            );
            return;
        }

        const controller = new AdbDaemonSocketController({
            dispatcher: this,
            localId,
            remoteId,
            localCreated: false,
            service,
            availableWriteBytes,
        });

        try {
            await handler(controller.socket);
            this.#sockets.set(localId, controller);
            await this.#sendOkay(
                localId,
                remoteId,
                this.options.initialDelayedAckBytes,
            );
        } catch {
            await this.sendPacket(
                AdbCommand.Close,
                0,
                remoteId,
                EmptyUint8Array,
            );
        }
    }

    async #handleWrite(packet: AdbPacketData) {
        const socket = this.#sockets.get(packet.arg1);
        if (!socket) {
            throw new Error(`Unknown local socket id: ${packet.arg1}`);
        }

        let handled = false;

        const promises: Promise<void>[] = [
            (async () => {
                const received = await socket.enqueue(packet.payload);
                if (received && this.#sockets.get(packet.arg1) === socket) {
                    await this.#sendOkay(
                        packet.arg1,
                        packet.arg0,
                        packet.payload.length,
                    );
                }
                handled = true;
            })(),
        ];

        if (this.options.readTimeLimit) {
            promises.push(
                (async () => {
                    await delay(this.options.readTimeLimit!);
                    if (!handled && this.#sockets.get(packet.arg1) === socket) {
                        throw new Error(
                            `readable of \`${socket.service}\` has stalled for ${this.options.readTimeLimit} milliseconds`,
                        );
                    }
                })(),
            );
        }

        await Promise.race(promises);
    }

    async createSocket(service: string): Promise<AdbSocket> {
        if (this.#closed || this.#closing) throw new Error("ADB transport closed");
        // Some adbd builds read abstract socket names as C strings even on newer protocols.
        if (this.options.appendNullToServiceString || service.startsWith("localabstract:")) {
            service += "\0";
        }

        const localId = this.#nextId++;
        const result = new PromiseResolver<AdbSocket>();
        const pending: PendingOpen = { service, result, sent: false };
        this.#pending.set(localId, pending);
        // Keep the request cancellable by transport teardown even if OKAY
        // has arrived but the USB OUT completion is still pending.
        void this.sendPacket(
            AdbCommand.Open, localId, this.options.initialDelayedAckBytes, service,
        ).then(() => {
            if (!this.#pending.has(localId)) return;
            pending.sent = true;
            if (pending.socket) result.resolve(pending.socket);
        }, result.reject);
        try {
            const socket = await result.promise;
            if (this.#closed || this.#closing) throw new Error("ADB transport closed");
            return socket;
        } catch (error) {
            this.#sockets.get(localId)?.dispose();
            this.#sockets.delete(localId);
            throw error;
        } finally {
            this.#pending.delete(localId);
        }
    }

    #rejectPending(error: Error) {
        for (const { result } of this.#pending.values()) result.reject(error);
        this.#pending.clear();
    }

    addReverseTunnel(service: string, handler: AdbIncomingSocketHandler) {
        this.#incomingSocketHandlers.set(service, handler);
    }

    removeReverseTunnel(address: string) {
        this.#incomingSocketHandlers.delete(address);
    }

    clearReverseTunnels() {
        this.#incomingSocketHandlers.clear();
    }

    async sendPacket(
        command: AdbCommand,
        arg0: number,
        arg1: number,
        // PERF: It's slightly faster to not use default parameter values
        payload: string | Uint8Array,
    ): Promise<void> {
        if (this.#closed) throw new Error("ADB transport closed");
        if (typeof payload === "string") {
            payload = encodeUtf8(payload);
        }

        if (payload.length > this.options.maxPayloadSize) {
            throw new TypeError("payload too large");
        }

        await Consumable.WritableStream.write(this.#writer, {
            command,
            arg0,
            arg1,
            payload,
            checksum: this.options.calculateChecksum
                ? calculateChecksum(payload)
                : 0,
            magic: command ^ 0xffffffff,
        });
    }

    close() {
        return this.#closing ??= this.#close();
    }

    async #close() {
        if (this.#closed) return;
        this.#rejectPending(new Error("ADB transport closed"));
        try {
            // Send CLSE on a live transport before releasing its output.
            await Promise.all(Array.from(this.#sockets.values(), (socket) => socket.close()));
        } finally {
            this.#dispose();
            this.#readAbortController.abort();
            if (this.options.preserveConnection) {
                this.#writer.releaseLock();
            } else {
                await this.#writer.close();
            }
        }
    }

    #dispose(error?: unknown) {
        if (this.#closed) return;
        this.#closed = true;
        this.#rejectPending(new Error("ADB transport disconnected", { cause: error }));
        for (const socket of this.#sockets.values()) {
            socket.dispose();
        }
        this.#sockets.clear();
        this.#incomingSocketHandlers.clear();
        if (error === undefined) this.#disconnected.resolve();
        else this.#disconnected.reject(error);
    }
}
