// SPDX-License-Identifier: MIT

function reverse(arr: any[]): any[] {
  const length = arr.length
  const result = new Array<any>(length)
  const lastIndex = length - 1
  for (let index = 0; index <= lastIndex; index++) {
    result[lastIndex - index] = arr[index]
  }
  return result
}

export = reverse
