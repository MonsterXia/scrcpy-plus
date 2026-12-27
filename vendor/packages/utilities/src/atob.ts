// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import base64 = require('./base64')
import bytesToStr = require('./bytesToStr')
import isNode = require('./isNode')
import root = require('./root')

declare const UTILITY_TEST_FALLBACK: boolean
// This module is compiled without ambient Node types for shared browser entry points.
declare const Buffer: { from(input: string, encoding: 'base64'): { toString(encoding: 'binary'): string } }

const atob: (str: string) => string = isNode
  ? function exports(str) { return Buffer.from(str, 'base64').toString('binary') }
  : root.atob && !UTILITY_TEST_FALLBACK
    ? root.atob
    : function exports(str: string) { return bytesToStr(base64.decode(str), 'binary') }

export = atob
