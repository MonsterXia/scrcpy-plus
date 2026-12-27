// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import objToStr = require('./objToStr')

function isFile(val: any): boolean {
    return objToStr(val) === '[object File]'
}

export = isFile
