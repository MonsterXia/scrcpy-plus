// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import trim = require('./trim')
import unique = require('./unique')

// The initial character is word/dot; following characters stop at the
// historical delimiter set, not at a URL parser's authority boundary.
const urlSpans = /(?:https?|ftp):\/\/[\w.][^"\\<>\x20\t-\r[\]\u2100-\uffff(),]*/gi

const extractUrls = function exports(str: string): string[] {
  const matches = str.match(urlSpans)
  if (!matches) return []
  const cleaned: string[] = []
  for (const match of matches) cleaned.push(trim(match))
  // Reuse the last-occurrence rule, including on hosts without Object.create.
  return unique(cleaned)
}

export = extractUrls
