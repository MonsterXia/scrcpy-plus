// SPDX-License-Identifier: MIT
const intrinsicTag = Object.prototype.toString

function objToStr(val: any): string {
  return intrinsicTag.call(val)
}

export = objToStr
