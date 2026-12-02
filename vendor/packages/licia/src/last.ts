// SPDX-License-Identifier: MIT

function last(arr: any[]): any {
  const length = arr && arr.length
  if (length) return arr[length - 1]
}

export = last
