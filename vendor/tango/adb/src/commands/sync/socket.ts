import type {
    MaybeConsumable,
    WritableStreamDefaultWriter,
} from "@yume-chan/stream-extra";
import {
    BufferCombiner,
    BufferedReadableStream,
    Consumable,
} from "@yume-chan/stream-extra";
import type { AsyncExactReadable } from "@yume-chan/struct";

import type { AdbSocket } from "../../adb.js";
import { AutoResetEvent } from "../../utils/index.js";

export class AdbSyncSocketLocked implements AsyncExactReadable {
    readonly #writer: WritableStreamDefaultWriter<MaybeConsumable<Uint8Array>>;
    readonly #readable: BufferedReadableStream;
    readonly #socketLock: AutoResetEvent;
    readonly #writeLock = new AutoResetEvent();
    readonly #combiner: BufferCombiner;
    readonly #closeSocket: () => Promise<void>;
    #closing: Promise<void> | undefined;

    get closed() {
        return this.#closing !== undefined;
    }

    get position() {
        return this.#readable.position;
    }

    constructor(
        writer: WritableStreamDefaultWriter<MaybeConsumable<Uint8Array>>,
        readable: BufferedReadableStream,
        bufferSize: number,
        lock: AutoResetEvent,
        closeSocket: () => Promise<void> = async () => {},
    ) {
        this.#writer = writer;
        this.#readable = readable;
        this.#socketLock = lock;
        this.#combiner = new BufferCombiner(bufferSize);
        this.#closeSocket = closeSocket;
    }

    #write(buffer: Uint8Array) {
        // `#combiner` will reuse the buffer, so we need to use the Consumable pattern
        return Consumable.WritableStream.write(this.#writer, buffer);
    }

    async flush() {
        try {
            await this.#writeLock.wait();
            const buffer = this.#combiner.flush();
            if (buffer) {
                await this.#write(buffer);
            }
        } finally {
            this.#writeLock.notifyOne();
        }
    }

    async write(data: Uint8Array) {
        try {
            await this.#writeLock.wait();
            for (const buffer of this.#combiner.push(data)) {
                await this.#write(buffer);
            }
        } finally {
            this.#writeLock.notifyOne();
        }
    }

    async readExactly(length: number) {
        // The request may still be in the internal buffer.
        // Call `flush` to send it before starting reading
        await this.flush();
        return await this.#readable.readExactly(length);
    }

    release(): void {
        // In theory, the writer shouldn't leave anything in the buffer,
        // but to be safe, call `flush` to throw away any remaining data.
        this.#combiner.flush();
        this.#socketLock.notifyOne();
    }

    close() {
        return this.#closing ??= (async () => {
            await Promise.all([this.#readable.cancel(), this.#closeSocket()]);
        })();
    }
}

export class AdbSyncSocket {
    readonly #lock = new AutoResetEvent();
    readonly #locked: AdbSyncSocketLocked;

    constructor(socket: AdbSocket, bufferSize: number) {
        this.#locked = new AdbSyncSocketLocked(
            socket.writable.getWriter(),
            new BufferedReadableStream(socket.readable),
            bufferSize,
            this.#lock,
            async () => { await socket.close(); },
        );
    }

    async lock() {
        await this.#lock.wait();
        if (this.#locked.closed) {
            this.#lock.notifyOne();
            throw new Error("ADB SYNC socket closed");
        }
        return this.#locked;
    }

    async close() {
        await this.#locked.close();
    }
}
