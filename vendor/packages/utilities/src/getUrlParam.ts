// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Url = require('./Url')

const getUrlParam = function exports(name: string, url?: string): string | undefined {
  // Preserve the published signature and the raw lookup (which can also return
  // an array when the same query key occurs more than once).
  return new Url(url).query[name]
}

export = getUrlParam
