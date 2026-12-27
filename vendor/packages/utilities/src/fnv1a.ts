// SPDX-License-Identifier: MIT
/* module
 * since: 1.10.0
 * callMode: legacy
 */
const fnv1a = function exports(str: string): number {
  let hash = 0x811c9dc5
  for (let i = 0, length = str.length; i < length; i++) {
    const mixed = hash ^ str.charCodeAt(i)
    // Multiply by 0x01000193 modulo 2^32. Splitting off the high term
    // keeps the remaining product exact and does not require Math.imul.
    hash = (mixed * 0x193 + (mixed << 24)) | 0
  }
  return hash >>> 0
}

export = fnv1a
