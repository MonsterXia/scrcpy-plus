// SPDX-License-Identifier: MIT
import contain = require('./contain')

function intersect(...arr: any[][]): any[]
function intersect(first?: any[], ...peers: any[][]): any[] {
  const source = first! // The variadic signature still needs a first array at runtime.
  const result: any[] = []
  candidates: for (let index = 0, end = source.length; index < end; index++) {
    const value = source[index]
    if (contain(result, value)) continue
    for (const peer of peers) {
      if (!contain(peer, value)) continue candidates
    }
    result.push(value)
  }
  return result
}

export = intersect
