// SPDX-License-Identifier: MIT
function endWith(str: string, suffix: string): boolean {
  const offset = str.length - suffix.length
  return offset >= 0 && str.indexOf(suffix, offset) === offset
}

export = endWith
