// SPDX-License-Identifier: MIT
import isArr = require('./isArr')
import safeGet = require('./safeGet')
import type types = require('./types')

function property(path: string | string[]): types.AnyFn {
    if (isArr(path)) return (value: any) => safeGet(value, path)
    return (value: any) => value == null ? undefined : value[path]
}

export = property
