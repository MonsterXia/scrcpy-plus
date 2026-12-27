// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

declare const UTILITY_TEST_FALLBACK: boolean

function hasArrayTag(value: any): value is any[] {
    return objToStr(value) === '[object Array]'
}

const host = Array as { isArray?: (val: any) => val is any[] }
const isArr: (val: any) => val is any[] = host.isArray && !UTILITY_TEST_FALLBACK
    ? host.isArray : hasArrayTag

export = isArr
