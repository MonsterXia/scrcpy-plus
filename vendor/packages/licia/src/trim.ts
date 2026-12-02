// SPDX-License-Identifier: MIT
function trim(str: string, chars?: string | string[]): string {
  if (chars == null) {
    if (typeof str.trim === 'function') return str.trim()
    const leftTrimmed = str.replace(/^\s+/, '') as string & { trimRight?: () => string }
    if (typeof leftTrimmed.trimRight === 'function') return leftTrimmed.trimRight()
    // Historically the manual right trim recognizes only these six ASCII units.
    str = leftTrimmed
    chars = ' \t\n\v\f\r'
  }

  const characters = chars
  function matches(unit: string): boolean {
    if (typeof characters === 'string') return characters.indexOf(unit) >= 0
    for (let index = 0; index < characters.length; index++) {
      if (characters[index] === unit) return true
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
