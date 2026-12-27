// SPDX-License-Identifier: MIT
import isFn = require('./isFn')

declare const wx: { openLocation?: unknown } | undefined
const isMiniProgram: boolean = typeof wx !== 'undefined' && isFn(wx.openLocation)

export = isMiniProgram
