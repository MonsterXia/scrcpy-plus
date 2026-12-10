import type { Adb, AdbSocket } from "@yume-chan/adb";
import { AdbReverseNotSupportedError, NOOP } from "@yume-chan/adb";
import type { MaybePromiseLike } from "@yume-chan/async";
import { delay } from "@yume-chan/async";
import type { Disposable } from "@yume-chan/event";
import type {
    Consumable,
    PushReadableStreamController,
    ReadableStream,
    ReadableStreamDefaultReader,
    ReadableWritablePair,
} from "@yume-chan/stream-extra";
import {
    BufferedReadableStream,
    PushReadableStream,
} from "@yume-chan/stream-extra";

export interface AdbScrcpyConnectionOptions {
    scid: string | undefined;

    video: boolean;

    audio: boolean;

    /**
     * Whether to create a control stream
     */
    control: boolean;

    /**
     * In forward tunnel mode, read a byte from video socket on start to detect connection issues
     */
    sendDummyByte: boolean;
}

export const SCRCPY_SOCKET_NAME_PREFIX = "scrcpy";

export interface AdbScrcpyConnectionStreams {
    video?: ReadableStream<Uint8Array>;
    audio?: ReadableStream<Uint8Array>;
    control?: ReadableWritablePair<Uint8Array, Consumable<Uint8Array>>;
}

export abstract class AdbScrcpyConnection implements Disposable {
    protected adb: Adb;

    protected options: AdbScrcpyConnectionOptions;

    protected socketName: string;

    constructor(adb: Adb, options: AdbScrcpyConnectionOptions) {
        this.adb = adb;
        this.options = options;
        this.socketName = this.getSocketName();
    }

    initialize(): MaybePromiseLike<void> {
        // pure virtual method
    }

    protected getSocketName(): string {
        let socketName = "localabstract:" + SCRCPY_SOCKET_NAME_PREFIX;
        if (this.options.scid !== undefined) {
            socketName += "_" + this.options.scid.padStart(8, "0");
        }
        return socketName;
    }

    abstract getStreams(): MaybePromiseLike<AdbScrcpyConnectionStreams>;

    dispose(): void {
        // pure virtual method
    }
}

export class AdbScrcpyForwardConnection extends AdbScrcpyConnection {
    #disposed = false;
    #starting = new Set<AdbSocket>();

    async #connectAndRetry(
        sendDummyByte: boolean,
    ): Promise<ReadableWritablePair<Uint8Array, Consumable<Uint8Array>>> {
        for (let i = 0; !this.#disposed && i < 100; i += 1) {
            let socket: AdbSocket | undefined;
            try {
                socket = await this.adb.createSocket(this.socketName);
                this.#starting.add(socket);
                if (this.#disposed) throw new Error("Scrcpy connection closed");
                if (sendDummyByte) {
                    // Can't guarantee the stream will preserve message boundaries,
                    // so buffer the stream
                    const buffered = new BufferedReadableStream(
                        socket.readable,
                    );
                    // Skip the dummy byte
                    // Google ADB forward tunnel listens on a socket on the computer,
                    // when a client connects to that socket, Google ADB will forward
                    // the connection to the socket on the device.
                    // However, connecting to that socket will always succeed immediately,
                    // which doesn't mean that Google ADB has connected to
                    // the socket on the device.
                    // Thus Scrcpy server sends a dummy byte to the socket, to let the client
                    // know that the connection is truly established.
                    await buffered.readExactly(1);
                    return {
                        readable: buffered.release(),
                        writable: socket.writable,
                    };
                }
                return socket;
            } catch {
                if (socket && this.#starting.delete(socket)) {
                    try { await socket.close(); } catch { /* Socket already disconnected. */ }
                }
                // Maybe the server is still starting
                if (!this.#disposed) await delay(100);
            }
        }
        throw new Error(`Can't connect to server after 100 retries`);
    }

    override async getStreams(): Promise<AdbScrcpyConnectionStreams> {
        let { sendDummyByte } = this.options;

        const streams: AdbScrcpyConnectionStreams = {};

        if (this.options.video) {
            const stream = await this.#connectAndRetry(sendDummyByte);
            streams.video = stream.readable;
            sendDummyByte = false;
        }

        if (this.options.audio) {
            const stream = await this.#connectAndRetry(sendDummyByte);
            streams.audio = stream.readable;
            sendDummyByte = false;
        }

        if (this.options.control) {
            const stream = await this.#connectAndRetry(sendDummyByte);
            streams.control = stream;
            sendDummyByte = false;
        }

        if (this.#disposed) throw new Error("Scrcpy connection closed");
        this.#starting.clear();
        return streams;
    }

    override dispose(): void {
        this.#disposed = true;
        for (const socket of this.#starting) {
            void Promise.resolve().then(() => socket.close()).catch(NOOP);
        }
        this.#starting.clear();
    }
}

export class AdbScrcpyReverseConnection extends AdbScrcpyConnection {
    #streams: ReadableStreamDefaultReader<AdbSocket> | undefined;
    #address: string | undefined;
    #starting = new Set<AdbSocket>();
    #disposed = false;

    override async initialize(): Promise<void> {
        // try to unbind first
        await this.adb.reverse.remove(this.socketName).catch((e) => {
            if (e instanceof AdbReverseNotSupportedError) {
                throw e;
            }

            // Ignore other errors when unbinding
        });
        if (this.#disposed) throw new Error("Scrcpy connection closed");

        let queueController: PushReadableStreamController<AdbSocket>;
        const queue = new PushReadableStream<AdbSocket>((controller) => {
            queueController = controller;
        });
        this.#streams = queue.getReader();
        const address = await this.adb.reverse.add(
            this.socketName,
            async (socket) => {
                if (this.#disposed) throw new Error("Scrcpy connection closed");
                this.#starting.add(socket);
                if (!await queueController.enqueue(socket)) {
                    throw new Error("Scrcpy connection closed");
                }
            },
        );
        if (this.#disposed) {
            void this.adb.reverse.remove(address).catch(NOOP);
            throw new Error("Scrcpy connection closed");
        }
        this.#address = address;
    }

    async #accept(): Promise<AdbSocket> {
        const result = await this.#streams?.read();
        if (!result || result.done || this.#disposed) throw new Error("Scrcpy connection closed");
        return result.value;
    }

    async getStreams(): Promise<AdbScrcpyConnectionStreams> {
        const streams: AdbScrcpyConnectionStreams = {};
        const accepted: AdbSocket[] = [];

        if (this.options.video) {
            const stream = await this.#accept();
            accepted.push(stream);
            streams.video = stream.readable;
        }

        if (this.options.audio) {
            const stream = await this.#accept();
            accepted.push(stream);
            streams.audio = stream.readable;
        }

        if (this.options.control) {
            const stream = await this.#accept();
            accepted.push(stream);
            streams.control = stream;
        }

        if (this.#disposed) throw new Error("Scrcpy connection closed");
        for (const socket of accepted) this.#starting.delete(socket);
        return streams;
    }

    override dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        void this.#streams?.cancel().catch(NOOP);
        for (const socket of this.#starting) {
            void Promise.resolve().then(() => socket.close()).catch(NOOP);
        }
        this.#starting.clear();

        // Don't await this!
        // `reverse.remove`'s response will never arrive
        // before we read all pending data from Scrcpy streams
        // NOOP: failed to remove reverse tunnel is not a big deal
        if (this.#address) void this.adb.reverse.remove(this.#address).catch(NOOP);
    }
}
