// SPDX-License-Identifier: MIT
let sequence = 0

function uniqId(prefix?: string): string {
    const id = '' + ++sequence
    return prefix ? prefix + id : id
}

export = uniqId
