// SPDX-License-Identifier: MIT
import flatten = require('./flatten')
import unique = require('./unique')

function union(...arr: any[][]): any[] {
  // unique uses strict equality and retains the last occurrence.
  return unique(flatten(arr))
}

export = union
