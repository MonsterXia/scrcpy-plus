// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import base64 = require('./base64')
import isNode = require('./isNode')
import map = require('./map')
import root = require('./root')

declare const UTILITY_TEST_FALLBACK: boolean
declare const Buffer: { from(input: string, encoding: 'binary'): { toString(encoding: 'base64'): string } }

const btoa: (str: string) => string = isNode
  ? function exports(str) { return Buffer.from(str, 'binary').toString('base64') }
  : root.btoa && !UTILITY_TEST_FALLBACK
    ? root.btoa
    // Unlike the Buffer branch, the old software path passes full code units.
    : function exports(str: string) { return base64.encode(map(str, unit => unit.charCodeAt(0))) }

export = btoa
