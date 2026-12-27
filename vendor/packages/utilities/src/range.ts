// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function range(start: number, end?: number, step?: number): number[] {
  const first = end == null ? 0 : start
  const limit = end == null ? start || 0 : end
  const stride = step || (limit < first ? -1 : 1)
  const size = Math.max(0, Math.ceil((limit - first) / stride))
  const values: number[] = new Array(size)

  // Repeated addition (rather than first + index * stride) preserves rounding
  // and the original addition semantics for untyped inputs.
  let current = first
  for (let index = 0; index < size; index++) {
    values[index] = current
    current += stride
  }
  return values
}

export = range
