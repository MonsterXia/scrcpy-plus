// SPDX-License-Identifier: MIT

function idxOf(arr: any[], val: any, fromIdx?: number): number {
  return Array.prototype.indexOf.call(arr, val, fromIdx)
}

export = idxOf
