// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import objToStr = require('./objToStr')

function isBlob(val: any): boolean {
    return objToStr(val) === '[object Blob]'
}

export = isBlob
