// SPDX-License-Identifier: MIT
import identity = require('./identity')
import isArr = require('./isArr')
import isFn = require('./isFn')
import isObj = require('./isObj')
import matcher = require('./matcher')
import optimizeCb = require('./optimizeCb')
import property = require('./property')
import type types = require('./types')

function safeCb(val?: any, ctx?: any, argCount?: number): types.AnyFn {
    if (val == null) return identity
    if (isFn(val)) return optimizeCb(val as types.AnyFn, ctx, argCount)
    return isObj(val) && !isArr(val) ? matcher(val) : property(val)
}

export = safeCb
