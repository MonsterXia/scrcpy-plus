// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import root = require('./root')

const coerceToFinite: (value: any) => boolean = root.isFinite
const isUnparseable: (value: number) => boolean = root.isNaN

function isFinite(value: any): boolean {
  // The global finite check alone would accept blanks and booleans.
  if (!coerceToFinite(value)) return false
  return !isUnparseable(parseFloat(value))
}

export = isFinite
