// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

type Cache = Record<string, number>

const hasEntry = Object.prototype.hasOwnProperty

const fibonacci: (index: number) => number = function cached(index) {
  // Deep imports have historically exposed a replaceable cache. Capture it
  // before key coercion, and look it up anew for each recursive call.
  const entries = (cached as typeof fibonacci & { cache: Cache }).cache
  const key = '' + index
  if (!hasEntry.call(entries, key)) {
    entries[key] = index < 2 ? index : cached(index - 1) + cached(index - 2)
  }
  return entries[key]
}

;(fibonacci as typeof fibonacci & { cache: Cache }).cache = {}

export = fibonacci
