// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import escapeRegExp = require('./escapeRegExp')
import extractUrls = require('./extractUrls')
import type types = require('./types')

function anchor(url: string): string {
  // This formats trusted text; it does not HTML-escape or sanitize it.
  return '<a href="' + url + '">' + url + '</a>'
}

const linkify = function exports(str: string, hyperlink?: types.AnyFn): string {
  const replace = hyperlink || anchor
  let result = str
  // Replace against the updated text so callbacks see native offsets and the
  // same input a later, overlapping literal replacement would see.
  for (const url of extractUrls(str)) {
    result = result.replace(new RegExp(escapeRegExp(url), 'g'), replace)
  }
  return result
}

export = linkify
