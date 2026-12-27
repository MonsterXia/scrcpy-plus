// SPDX-License-Identifier: MIT
import toArr = require('./toArr')

function concat(...args: any[][]): any[] {
  let result: any[] = []
  // Concatenate each converted argument separately: real arrays keep holes
  // and native spreadability, unlike the dense conversions of array-likes.
  for (const input of args) result = result.concat(toArr(input))
  return result
}

export = concat
