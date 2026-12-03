// SPDX-License-Identifier: MIT
import isBrowser = require('./isBrowser')

declare const global: any
const root: any = isBrowser ? window : global

export = root
