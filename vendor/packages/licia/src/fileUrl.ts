// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import normalizePath = require('./normalizePath')

const fileUrl = function exports(path: string): string {
  const slashed = normalizePath(path)
  const rooted = slashed.charAt(0) === '/' ? slashed : '/' + slashed
  // Encode as a path, not as a composed URL with a query or fragment.
  const escaped = encodeURI(rooted).replace(/[?#]/g, char => char === '#' ? '%23' : '%3F')
  return 'file://' + escaped
}

export = fileUrl
