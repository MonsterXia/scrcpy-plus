// SPDX-License-Identifier: MIT
/* module
 * since: 1.23.0
 * env: node
 */
// The standalone Utilities build includes no Node ambient types (including in
// isolated fallback directories). Consumer declarations resolve `stream`.
// @ts-ignore -- Node stream types are supplied by the consumer.
import type stream = require('stream')
import reduce = require('./reduce')

function pipe(...streams: stream.Stream[]): void {
  // The next hop is the return from pipe(), not necessarily its argument.
  type Stage = { pipe(to: Stage): Stage }
  reduce<Stage, Stage>(streams as Stage[], (from, to) => from.pipe(to))
}

export = pipe
