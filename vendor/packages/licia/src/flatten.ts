// SPDX-License-Identifier: MIT
import isArr = require('./isArr')

function append(input: ArrayLike<unknown>, output: unknown[]): void {
  let remaining = input.length
  let index = 0
  // Read every slot in order, finishing a nested array before reading its
  // next sibling. Length is captured independently on entering each array.
  while (remaining--) {
    const value = input[index++]
    if (isArr(value)) append(value, output)
    else output.push(value)
  }
}

function flatten(arr: any[]): any[] {
  const result: unknown[] = []
  append(arr, result)
  return result
}

export = flatten
