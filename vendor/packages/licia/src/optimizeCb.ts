// SPDX-License-Identifier: MIT
import type types = require('./types')

function optimizeCb(fn: types.AnyFn, ctx: any, argCount?: number): types.AnyFn {
    if (ctx === undefined) return fn
    const arity = argCount == null ? 3 : argCount
    if (arity === 1) return function (value: any) {
        return fn.call(ctx, value)
    }
    if (arity === 3) return function (value: any, key: any, source: any) {
        return fn.call(ctx, value, key, source)
    }
    if (arity === 4) return function (memo: any, value: any, key: any, source: any) {
        return fn.call(ctx, memo, value, key, source)
    }
    return function () {
        return fn.apply(ctx, arguments as unknown as any[])
    }
}

export = optimizeCb
