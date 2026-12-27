// SPDX-License-Identifier: MIT
import size = require('./size')

function longest(arr: string[]): string
function longest(arr: string[]): string | undefined {
    if (arr.length < 1) return undefined
    let winner = arr[0]
    let largest = size(arr[0])
    for (let index = 1, length = arr.length; index < length; index++) {
        const lengthHere = size(arr[index])
        if (!(lengthHere > largest)) continue
        // Keep the first item on a tie, and return the item rather than its size.
        winner = arr[index]
        largest = lengthHere
    }
    return winner
}

export = longest
