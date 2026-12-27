// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
const isAbsoluteUrl = function exports(url: string): boolean {
  // Concatenation via the string method uses the same string-hint coercion as RegExp.test.
  const text = ''.concat(url)
  const first = text.charCodeAt(0)
  if (!(first >= 97 && first <= 122)) return false
  const colon = text.indexOf(':')
  return colon > 0 && !/[^a-z0-9+.-]/.test(text.slice(1, colon))
}

export = isAbsoluteUrl
