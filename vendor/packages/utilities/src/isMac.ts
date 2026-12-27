// SPDX-License-Identifier: MIT
import detectOs = require('./detectOs')

const isMac: boolean = detectOs() === 'os x'
export = isMac
