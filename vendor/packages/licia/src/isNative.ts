// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import isObj = require('./isObj')
import isFn = require('./isFn')
import toSrc = require('./toSrc')

const nativeSource = toSrc(Object.prototype.hasOwnProperty)
    .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    .replace(/hasOwnProperty|(function).*?(?=\\\()| for .+?(?=\\\])/g, '$1.*?')
const nativeFunction = new RegExp('^' + nativeSource + '$')
const hostConstructor = /^\[object .+?Constructor\]$/

const isNative = function exports(val: any): boolean {
    if (!isObj(val)) return false
    const pattern = isFn(val) ? nativeFunction : hostConstructor
    return pattern.test(toSrc(val))
}

export = isNative
