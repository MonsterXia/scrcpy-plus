// SPDX-License-Identifier: MIT
const owns = Object.prototype.hasOwnProperty

function has(obj: {}, key: string): boolean {
    return owns.call(obj, key)
}

export = has
