// SPDX-License-Identifier: MIT
declare const UTILITY_TEST_FALLBACK: boolean

function readClock(): number {
    return new Date().getTime()
}

// Consumers of the normal build can still compare the native reference.
const clock = Date as { now?: () => number }
const now: () => number = clock.now && !UTILITY_TEST_FALLBACK ? clock.now : readClock
export = now
