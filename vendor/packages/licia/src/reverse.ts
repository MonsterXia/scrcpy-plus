// SPDX-License-Identifier: MIT

function reverse(arr: any[]): any[] {
  const length = arr.length
  const result = new Array<any>(length)
  for (let index = 0; index < length; index++) {
    result[length - index - 1] = arr[index]
  }
  return result
}

export = reverse
