// SPDX-License-Identifier: MIT
/* eslint-disable no-control-regex */
// Historical narrow matcher: even the literal | is an accepted terminator.
const color = /\x1B\[([0-9]{1,2}(;[0-9]{1,2})?)?[m|K]/g

function stripColor(str: string): string {
    return str.replace(color, '')
}

export = stripColor
