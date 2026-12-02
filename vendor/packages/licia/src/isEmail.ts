// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
const isEmail = function exports(val: string): boolean {
  // Match an unanchored local@domain.suffix shape within one line. Each
  // piece must have at least one code unit, not necessarily a valid mailbox character.
  for (const line of ''.concat(val).split(/[\r\n\u2028\u2029]/)) {
    const at = line.indexOf('@', 1)
    if (at < 0) continue
    const dot = line.indexOf('.', at + 2)
    if (dot >= 0 && dot < line.length - 1) return true
  }
  return false
}

export = isEmail
