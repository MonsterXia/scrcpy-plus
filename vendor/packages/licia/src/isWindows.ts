// SPDX-License-Identifier: MIT
import detectOs = require('./detectOs')

const isWindows: boolean = detectOs() === 'windows'
export = isWindows
