// SPDX-License-Identifier: MIT
declare function require(path: './utf8'): { decode(bytes: string, safe?: boolean): string }
const utf8 = require('./utf8')

function decodeUriComponent(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text.replace(/(?:%[a-f\d]{2})+/gi, run => {
      let bytes = ''
      for (let i = 1; i < run.length; i += 3) {
        bytes += String.fromCharCode(parseInt(run.slice(i, i + 2), 16))
      }
      return utf8.decode(bytes, true)
    })
  }
}

export = decodeUriComponent
