// SPDX-License-Identifier: MIT
function isStrBlank(str: string): boolean {
  for (let index = 0; index < str.length; index++) {
    const code = str.charCodeAt(index)
    if (code !== 32 && (code < 9 || code > 13)) return false
  }
  return true
}

export = isStrBlank
