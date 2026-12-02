// SPDX-License-Identifier: MIT

function isObj(val: any): boolean {
  return typeof val === 'function' || (typeof val === 'object' && val !== null)
}

export = isObj
