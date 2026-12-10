import type { ReadableWritablePair } from "./stream.js";
import { WritableStream } from "./stream.js";

/**
 * Pipe `pair.readable` to `writable`, then returns `pair.writable`.
 *
 * This is the opposite of `ReadableStream#pipeThrough()`.
 *
 * @param writable The `WritableStream` to write to.
 * @param pair A `TransformStream` that converts chunks.
 * @returns `pair`'s `writable` stream.
 */
export function pipeFrom<W, T>(
    writable: WritableStream<W>,
    pair: ReadableWritablePair<W, T>,
) {
    const writer = pair.writable.getWriter();
    const pipe = pair.readable.pipeTo(writable);
    return new WritableStream<T>({
        start(controller) {
            // A sink error can occur before the wrapper's close is called.
            void pipe.catch((error) => controller.error(error));
        },
        async write(chunk) {
            await writer.write(chunk);
        },
        async close() {
            await writer.close();
            await pipe;
        },
        async abort(reason) {
            await writer.abort(reason);
        },
    });
}
