// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
function isEl(val: any): val is Element {
    return !!(val && val.nodeType === 1)
}

export = isEl
