// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

function swap(arr: any[], a: number, b: number): any[] {
    // Read both positions before writing, even when the indices coincide.
    // Assignments materialize holes and keep the original receiver.
    const first = arr[a]
    const second = arr[b]
    arr[a] = second
    arr[b] = first
    return arr
}

export = swap
