// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
const convertBase = function exports(num: number | string, from: number, to: number): string {
  // Let parseInt coerce numeric inputs and parse only the valid prefix.
  // Rendering uses Number precision and its native radix validation.
  const integer = parseInt(num as string, from)
  return integer.toString(to)
}

export = convertBase
