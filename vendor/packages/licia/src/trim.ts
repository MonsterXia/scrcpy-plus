// SPDX-License-Identifier: MIT
function trim(str: string, chars?: string | string[]): string {
  function matches(unit: string): boolean {
    if (chars == null) return /\s/.test(unit)
    if (typeof chars === 'string') return chars.indexOf(unit) >= 0
    for (let index = 0; index < chars.length; index++) {
      if (chars[index] === unit) return true
    }
    return false
  }

  let first = 0
  let last = str.length
  while (first < last && matches(str.charAt(first))) first++
  while (first < last && matches(str.charAt(last - 1))) last--
  return str.slice(first, last)
}

export = trim
