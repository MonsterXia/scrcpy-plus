// SPDX-License-Identifier: MIT
export type RewindFrameResult =
  | { status: 'shown'; delta: number }
  | { status: 'off' | 'outside' | 'expired' | 'unknown' | 'empty' | 'failed' }

// A mirror replies only with availability and the signed time difference.
// The frame itself never crosses the IPC boundary.
export type IpcReplyRunRewind = (request: string, result: RewindFrameResult) => Promise<boolean>
