// SPDX-License-Identifier: MIT
import isFn = require('./isFn')
import isObj = require('./isObj')

declare const UTILITY_TEST_FALLBACK: boolean
const nativeGetPrototype = Object.getPrototypeOf
const ObjectConstructor = ({}).constructor

function getProto(obj: any): any {
    if (!isObj(obj)) return undefined
    if (nativeGetPrototype && !UTILITY_TEST_FALLBACK) return nativeGetPrototype(obj)

    const prototype = obj.__proto__
    if (prototype || prototype === null) return prototype
    if (isFn(obj.constructor)) return obj.constructor.prototype
    return obj instanceof ObjectConstructor ? ObjectConstructor.prototype : undefined
}

export = getProto
