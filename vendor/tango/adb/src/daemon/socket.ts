import { PromiseResolver } from "@yume-chan/async";
import type { Disposable } from "@yume-chan/event";
import type {
    PushReadableStreamController,
    ReadableStream,
    WritableStream,
    WritableStreamDefaultController,
} from "@yume-chan/stream-extra";
import { MaybeConsumable, PushReadableStream } from "@yume-chan/stream-extra";
import { EmptyUint8Array } from "@yume-chan/struct";

import type { AdbSocket } from "../adb.js";

import type { AdbPacketDispatcher } from "./dispatcher.js";
import { AdbCommand } from "./packet.js";

export interface AdbDaemonSocketInfo {
    localId: number;
    remoteId: number;

    localCreated: boolean;
    service: string;
}

export interface AdbDaemonSocketInit extends AdbDaemonSocketInfo {
    dispatcher: AdbPacketDispatcher;

    highWaterMark?: number | undefined;

    /**
     * The initial delayed ack byte count, or `Infinity` if delayed ack is disabled.
     */
    availableWriteBytes: number;
}

export class AdbDaemonSocketController
    implements AdbDaemonSocketInfo, AdbSocket, Disposable
{
    readonly #dispatcher!: AdbPacketDispatcher;

    readonly localId!: number;
    readonly remoteId!: number;
    readonly localCreated!: boolean;
    readonly service!: string;

    readonly #readable: ReadableStream<Uint8Array>;
    #readableController!: PushReadableStreamController<Uint8Array>;
    #lastEnqueue?: Promise<boolean>;
    #readEnded = false;
    get readable() {
        return this.#readable;
    }

    #writableController!: WritableStreamDefaultController;
    readonly writable: WritableStream<MaybeConsumable<Uint8Array>>;

    #closed = false;

    readonly #closedPromise = new PromiseResolver<undefined>();
    get closed() {
        return this.#closedPromise.promise;
    }

    readonly #socket: AdbDaemonSocket;
    get socket() {
        return this.#socket;
    }

    #availableWriteBytesChanged: PromiseResolver<void> | undefined;
    /**
     * When delayed ack is disabled, returns `Infinity` if the socket is ready to write
     * (exactly one packet can be written no matter how large it is), or `-1` if the socket
     * is waiting for ack message.
     *
     * When delayed ack is enabled, returns a non-negative finite number indicates the number of
     * bytes that can be written to the socket before waiting for ack message.
     */
    #availableWriteBytes = 0;

    constructor(options: AdbDaemonSocketInit) {
        this.#dispatcher = options.dispatcher;
        this.localId = options.localId;
        this.remoteId = options.remoteId;
        this.localCreated = options.localCreated;
        this.service = options.service;

        this.#readable = new PushReadableStream((controller) => {
            this.#readableController = controller;
            controller.abortSignal.addEventListener("abort", () => {
                // The peer won't receive any more ACKs after cancellation.
                void this.close().catch(() => {});
            });
        });

        this.writable = new MaybeConsumable.WritableStream<Uint8Array>({
            start: (controller) => {
                this.#writableController = controller;
                controller.signal.addEventListener("abort", () => {
                    this.#availableWriteBytesChanged?.reject(
                        controller.signal.reason,
                    );
                });
            },
            write: async (data) => {
                const size = data.length;
                const chunkSize = this.#dispatcher.options.maxPayloadSize;
                for (
                    let start = 0, end = chunkSize;
                    start < size;
                    start = end, end += chunkSize
                ) {
                    const chunk = data.subarray(start, end);
                    await this.#writeChunk(chunk);
                }
            },
        });

        this.#socket = new AdbDaemonSocket(this);
        this.#availableWriteBytes = options.availableWriteBytes;
    }

    #checkWritable() {
        this.#writableController.signal.throwIfAborted();
        if (this.#closed) throw new Error("ADB socket closed");
    }

    async #writeChunk(data: Uint8Array) {
        const length = data.length;
        while (this.#availableWriteBytes < length) {
            this.#checkWritable();
            // Only one lock is required because Web Streams API guarantees
            // that `write` is not reentrant.
            const resolver = new PromiseResolver<void>();
            this.#availableWriteBytesChanged = resolver;
            try {
                await resolver.promise;
            } finally {
                this.#availableWriteBytesChanged = undefined;
            }
        }
        this.#checkWritable();

        if (this.#availableWriteBytes === Infinity) {
            this.#availableWriteBytes = -1;
        } else {
            this.#availableWriteBytes -= length;
        }

        await this.#dispatcher.sendPacket(
            AdbCommand.Write,
            this.localId,
            this.remoteId,
            data,
        );
        this.#checkWritable();
    }

    async enqueue(data: Uint8Array): Promise<boolean> {
        if (this.#closed) return false;
        this.#lastEnqueue = this.#readableController.enqueue(data);
        try {
            return (await this.#lastEnqueue) && !this.#closed;
        } catch (error) {
            // A local close may race an enqueue queued behind backpressure.
            if (this.#closed) return false;
            throw error;
        }
    }

    #endRead(drain: boolean) {
        if (this.#readEnded) return;
        this.#readEnded = true;
        // PushReadableStream serializes enqueues. A remote CLSE follows all
        // received WRTEs, but neither other sockets nor closed wait for a read.
        if (drain && this.#lastEnqueue) {
            const finish = () => this.#readableController.close();
            void this.#lastEnqueue.then(finish, finish);
        } else {
            this.#readableController.close();
        }
    }

    public ack(bytes: number) {
        this.#availableWriteBytes += bytes;
        this.#availableWriteBytesChanged?.resolve();
    }

    #stopWriting() {
        if (this.#closed) return false;
        this.#closed = true;
        const error = new Error("ADB socket closed");
        this.#availableWriteBytesChanged?.reject(error);
        this.#writableController.error(error);
        return true;
    }

    async close(remote = false): Promise<void> {
        if (!this.#stopWriting()) return;
        this.#endRead(remote);
        await this.#dispatcher.sendPacket(
            AdbCommand.Close,
            this.localId,
            this.remoteId,
            EmptyUint8Array,
        );
    }

    dispose() {
        this.#stopWriting();
        this.#endRead(false);
        this.#closedPromise.resolve(undefined);
    }
}

/**
 * A duplex stream representing a socket to ADB daemon.
 */
export class AdbDaemonSocket implements AdbDaemonSocketInfo, AdbSocket {
    readonly #controller: AdbDaemonSocketController;

    get localId(): number {
        return this.#controller.localId;
    }
    get remoteId(): number {
        return this.#controller.remoteId;
    }
    get localCreated(): boolean {
        return this.#controller.localCreated;
    }
    get service(): string {
        return this.#controller.service;
    }

    get readable(): ReadableStream<Uint8Array> {
        return this.#controller.readable;
    }
    get writable(): WritableStream<MaybeConsumable<Uint8Array>> {
        return this.#controller.writable;
    }

    get closed(): Promise<undefined> {
        return this.#controller.closed;
    }

    constructor(controller: AdbDaemonSocketController) {
        this.#controller = controller;
    }

    close() {
        return this.#controller.close();
    }
}
