// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
const isUrl = function exports(val: string): boolean {
  const text = ''.concat(val)
  const prefix = /^(?:\w+:)?\/\//.exec(text)
  if (!prefix) return false
  const rest = text.slice(prefix[0].length)
  if (/\s/.test(rest)) return false
  if (rest.slice(0, 9) === 'localhost') return true

  // The heuristic checks the whole remainder, not a parsed hostname.
  const dot = rest.indexOf('.')
  return dot > 0 && rest.length - dot > 2
}

export = isUrl
