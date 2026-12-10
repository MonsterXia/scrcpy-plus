import { ReadableStream } from "@yume-chan/stream-extra";
import type { StructValue } from "@yume-chan/struct";
import { buffer, struct, u32 } from "@yume-chan/struct";

import { AdbSyncRequestId, adbSyncWriteRequest } from "./request.js";
import { AdbSyncError, adbSyncReadResponses, AdbSyncResponseId } from "./response.js";
import type { AdbSyncSocket } from "./socket.js";

export const AdbSyncDataResponse = struct(
    { data: buffer(u32) },
    { littleEndian: true },
);

export type AdbSyncDataResponse = StructValue<typeof AdbSyncDataResponse>;

export async function* adbSyncPullGenerator(
    socket: AdbSyncSocket,
    path: string,
): AsyncGenerator<Uint8Array, void, void> {
    const locked = await socket.lock();
    let done = false;
    try {
        await adbSyncWriteRequest(locked, AdbSyncRequestId.Receive, path);
        for await (const packet of adbSyncReadResponses(
            locked,
            AdbSyncResponseId.Data,
            AdbSyncDataResponse,
        )) {
            yield packet.data;
        }
        done = true;
    } catch (e) {
        done = true;
        if (!(e instanceof AdbSyncError)) await locked.close().catch(() => {});
        throw e;
    } finally {
        try {
            if (!done) {
                // A successful drain leaves the stream at the next response.
                for await (const packet of adbSyncReadResponses(
                    locked,
                    AdbSyncResponseId.Data,
                    AdbSyncDataResponse,
                )) {
                    void packet;
                }
            }
        } catch (error) {
            if (!(error instanceof AdbSyncError)) await locked.close().catch(() => {});
            throw error;
        } finally {
            locked.release();
        }
    }
}

export function adbSyncPull(
    socket: AdbSyncSocket,
    path: string,
): ReadableStream<Uint8Array> {
    return ReadableStream.from(adbSyncPullGenerator(socket, path));
}
