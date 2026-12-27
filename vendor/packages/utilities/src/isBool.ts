// SPDX-License-Identifier: MIT

function isBool(val: any): val is boolean {
  return typeof val === 'boolean'
}

export = isBool
