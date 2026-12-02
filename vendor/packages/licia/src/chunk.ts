// SPDX-License-Identifier: MIT

function chunk(arr: any[], size?: number): Array<any[]> {
  const width = size || 1
  const groups: any[][] = []
  const count = Math.ceil(arr.length / width)
  for (let group = 0; group < count; group++) {
    const start = group * width
    const end = start + width
    groups.push(arr.slice(start, end))
  }
  return groups
}

export = chunk
