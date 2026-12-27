// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

declare const process: unknown
const isNode: boolean = typeof process !== 'undefined' && objToStr(process) === '[object process]'
export = isNode
