// SPDX-License-Identifier: MIT
declare function require(path: './utf8'): { decode(bytes: string, safe?: boolean): string }
const utf8 = require('./utf8')

function decodeUriComponent(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    const runs = text.match(/(?:%[a-f\d]{2})+/gi) || []
    for (const run of runs) {
      let bytes = ''
      for (let i = 1; i < run.length; i += 3) {
        bytes += String.fromCharCode(parseInt(run.slice(i, i + 2), 16))
      }
      // The recovery path applies each substitution to the result so far.
      text = text.replace(run, utf8.decode(bytes, true))
    }
    return text
  }
}

export = decodeUriComponent
