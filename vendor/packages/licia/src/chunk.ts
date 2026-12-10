// SPDX-License-Identifier: MIT

function chunk(arr: any[], size?: number): Array<any[]> {
  const width = size || 1
  const groups: any[][] = []
  const count = Math.ceil(arr.length / width)
  if (count > 0xffffffff) throw new RangeError('Too many chunks')
  for (let group = 0; group < count; group++) {
    const start = group * width
    const end = start + width
    groups.push(arr.slice(start, end))
  }
  return groups
}

export = chunk
