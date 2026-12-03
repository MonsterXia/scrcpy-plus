// SPDX-License-Identifier: MIT
import filter = require('./filter')

function compact(arr: any[]): any[] {
  return filter(arr, value => !!value)
}

export = compact
