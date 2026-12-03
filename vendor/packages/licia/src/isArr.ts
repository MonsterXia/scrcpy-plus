// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

declare const LICIA_TEST: boolean

function hasArrayTag(value: any): value is any[] {
    return objToStr(value) === '[object Array]'
}

const host = Array as { isArray?: (val: any) => val is any[] }
const isArr: (val: any) => val is any[] = host.isArray && !LICIA_TEST
    ? host.isArray : hasArrayTag

export = isArr
