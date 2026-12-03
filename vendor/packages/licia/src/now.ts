// SPDX-License-Identifier: MIT
declare const LICIA_TEST: boolean

function readClock(): number {
    return new Date().getTime()
}

// Consumers of the normal build can still compare the native reference.
const clock = Date as { now?: () => number }
const now: () => number = clock.now && !LICIA_TEST ? clock.now : readClock
export = now
