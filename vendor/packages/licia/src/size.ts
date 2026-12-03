// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')

function size(obj: any): number {
  return isArrLike(obj) ? obj.length : keys(obj).length
}

export = size
