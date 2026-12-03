// SPDX-License-Identifier: MIT

function slice(array: any[], start?: number, end?: number): any[] {
  const length = array.length
  function bound(index: number | undefined, fallback: number): number {
    if (index == null) return fallback
    return index < 0 ? Math.max(length + index, 0) : Math.min(index, length)
  }
  let offset = bound(start, 0)
  const limit = bound(end, length)
  const result: any[] = []
  while (offset < limit) result.push(array[offset++])
  return result
}

export = slice
