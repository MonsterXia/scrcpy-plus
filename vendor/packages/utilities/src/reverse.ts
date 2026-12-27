// SPDX-License-Identifier: MIT

/* module
 * callMode: legacy
 */
function reverse(arr: any[]): any[] {
  const length = arr.length
  const result = new Array<any>(length)
  let lastIndex = length
  --lastIndex
  for (let index = 0; index <= lastIndex; index++) {
    result[lastIndex - index] = arr[index]
  }
  return result
}

export = reverse
