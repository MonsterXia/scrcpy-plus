// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
const strHash = function exports(str: string): number {
  let state = 5381
  // This hash walks the original UTF-16 units backwards.
  for (let end = str.length; end; end--) {
    const times32 = state << 5
    state += times32
    state += str.charCodeAt(end - 1)
  }
  return state >>> 0
}

export = strHash
