// SPDX-License-Identifier: MIT
/* module
 * since: 1.16.0
 */

function defined(...args: any[]): any {
    for (const value of args) if (value !== undefined) return value
    return undefined
}

export = defined
