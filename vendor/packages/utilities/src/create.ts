// SPDX-License-Identifier: MIT
import isObj = require('./isObj')

declare const UTILITY_TEST_FALLBACK: boolean
const nativeCreate = Object.create

function create(proto?: object): any {
    // Unlike Object.create, null and primitives request an ordinary object.
    if (!isObj(proto)) return {}
    if (nativeCreate && !UTILITY_TEST_FALLBACK) return nativeCreate(proto!)

    const Surrogate = function () {} as unknown as { new (): object; prototype: object }
    Surrogate.prototype = proto!
    return new Surrogate()
}

export = create
