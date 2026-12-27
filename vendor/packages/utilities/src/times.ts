// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 * since: 1.2.0
 */
import optimizeCb = require('./optimizeCb')

function times<T>(n: number, fn: (n: number) => T, ctx?: any): T[] {
  const result: T[] = Array(Math.max(0, n))
  const visit = optimizeCb(fn, ctx, 1)
  for (let index = 0; index < n; index++) result[index] = visit(index)
  return result
}

export = times
