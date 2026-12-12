import type { StructDeserializer, StructValue } from "@yume-chan/struct";
import { extend, string, u32 } from "@yume-chan/struct";

import { AdbSyncRequestId, adbSyncWriteRequest } from "./request.js";
import { AdbSyncError, AdbSyncResponseId, adbSyncReadResponses } from "./response.js";
import type { AdbSyncSocket } from "./socket.js";
import type { AdbSyncStat } from "./stat.js";
import {
    AdbSyncLstatResponse,
    AdbSyncStatErrorCode,
    AdbSyncStatResponse,
} from "./stat.js";

export interface AdbSyncEntry extends AdbSyncStat {
    name: string;
}

export const AdbSyncEntryResponse = extend(AdbSyncLstatResponse, {
    name: string(u32),
});

export type AdbSyncEntryResponse = StructValue<typeof AdbSyncEntryResponse>;

export const AdbSyncEntry2Response = extend(AdbSyncStatResponse, {
    name: string(u32),
});

export type AdbSyncEntry2Response = StructValue<typeof AdbSyncEntry2Response>;

async function* readDirectory<T>(
    socket: AdbSyncSocket,
    path: string,
    request: number,
    response: number,
    type: StructDeserializer<T>,
): AsyncGenerator<T, void, void> {
    const locked = await socket.lock();
    try {
        await adbSyncWriteRequest(locked, request, path);
        const entries = adbSyncReadResponses(locked, response, type);
        // Keep the iterator open on early return so the next request starts
        // after DONE. A for-await loop would close it before the finally.
        try {
            for (;;) {
                const entry = await entries.next();
                if (entry.done) return;
                yield entry.value;
            }
        } finally {
            for await (const entry of entries) void entry;
        }
    } catch (error) {
        // A complete FAIL response is also a valid end of the request.
        if (!(error instanceof AdbSyncError)) await locked.close().catch(() => {});
        throw error;
    } finally {
        locked.release();
    }
}

export async function* adbSyncOpenDirV2(
    socket: AdbSyncSocket,
    path: string,
): AsyncGenerator<AdbSyncEntry2Response, void, void> {
    for await (const item of readDirectory(
        socket, path, AdbSyncRequestId.ListV2, AdbSyncResponseId.Entry2, AdbSyncEntry2Response,
    )) {
        // LIST omits entries whose lstat failed, LIS2 returns the error.
        if (item.error === AdbSyncStatErrorCode.SUCCESS) yield item;
    }
}

export async function* adbSyncOpenDirV1(
    socket: AdbSyncSocket,
    path: string,
): AsyncGenerator<AdbSyncEntryResponse, void, void> {
    yield* readDirectory(
        socket, path, AdbSyncRequestId.List, AdbSyncResponseId.Entry, AdbSyncEntryResponse,
    );
}

export async function* adbSyncOpenDir(
    socket: AdbSyncSocket,
    path: string,
    v2: boolean,
): AsyncGenerator<AdbSyncEntry, void, void> {
    if (v2) {
        yield* adbSyncOpenDirV2(socket, path);
    } else {
        for await (const item of adbSyncOpenDirV1(socket, path)) {
            // Convert to same format as `AdbSyncEntry2Response` for easier consumption.
            // However it will add some overhead.
            yield {
                mode: item.mode,
                size: BigInt(item.size),
                mtime: BigInt(item.mtime),
                get type() {
                    return item.type;
                },
                get permission() {
                    return item.permission;
                },
                name: item.name,
            };
        }
    }
}
