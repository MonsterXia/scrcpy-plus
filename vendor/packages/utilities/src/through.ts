// SPDX-License-Identifier: MIT
/* module
 * env: node
 * callMode: legacy
 */
// The standalone Utilities compiler does not include ambient Node types; the
// public declaration still resolves the original stream types in consumers.
// @ts-ignore -- Node stream types are supplied by the consumer.
import stream = require('stream')
import extend = require('./extend')
import inherits = require('./inherits')
import isFn = require('./isFn')

// Node's Transform also accepts the old Transform.call(this, opts) form.
const Transform = stream.Transform as typeof stream.Transform & {
  (this: stream.Transform, opts?: stream.DuplexOptions): void
}

function pass(chunk: any, _encoding: string, done: through.TransformCallback): void {
  done(null, chunk)
}

function argumentsFor(opts: any, transform: unknown, flush: unknown) {
  if (isFn(opts)) {
    flush = transform
    transform = opts
    opts = {}
  }
  return {
    opts: opts as stream.DuplexOptions,
    transform: isFn(transform) ? transform as through.TransformFunction : pass,
    flush: isFn(flush) ? flush as through.FlushCallback : null,
  }
}

function instantiate(opts: stream.DuplexOptions, transform: through.TransformFunction, flush: through.FlushCallback | null): stream.Transform {
  const result = new Transform(opts)
  result._transform = transform
  if (flush) result._flush = flush
  return result
}

function through(transform?: through.TransformFunction, flush?: through.FlushCallback): stream.Transform
function through(opts?: stream.DuplexOptions, transform?: through.TransformFunction, flush?: through.FlushCallback): stream.Transform
function through(opts?: unknown, transform?: unknown, flush?: unknown): stream.Transform {
  const args = argumentsFor(opts, transform, flush)
  return instantiate(args.opts, args.transform, args.flush)
}

namespace through {
  export interface ThroughConstructor extends stream.Transform {
    new(opts?: stream.DuplexOptions): stream.Transform
    (opts?: stream.DuplexOptions): stream.Transform
  }
  export type TransformCallback = (err?: any, data?: any) => void
  export type TransformFunction = (this: stream.Transform, chunk: any, enc: string, callback: TransformCallback) => void
  export type FlushCallback = (this: stream.Transform, flushCallback: () => void) => void

  export function obj(transform?: TransformFunction, flush?: FlushCallback): stream.Transform
  export function obj(opts?: unknown, transform?: unknown, flush?: unknown): stream.Transform {
    const args = argumentsFor(opts, transform, flush)
    const options = extend({ objectMode: true, highWaterMark: 16 }, args.opts)
    return instantiate(options, args.transform, args.flush)
  }

  export function ctor(transform?: TransformFunction, flush?: FlushCallback): ThroughConstructor
  export function ctor(opts?: stream.DuplexOptions, transform?: TransformFunction, flush?: FlushCallback): ThroughConstructor
  export function ctor(opts?: unknown, transform?: unknown, flush?: unknown): ThroughConstructor {
    const args = argumentsFor(opts, transform, flush)
    function Through(this: stream.Transform, override?: stream.DuplexOptions): stream.Transform | void {
      if (!(this instanceof Through)) return new (Through as unknown as ThroughConstructor)(override)
      // extend mutates the shared options, so overrides persist for later instances.
      Transform.call(this, extend(args.opts, override))
    }
    inherits(Through, Transform)
    const prototype = Through.prototype as stream.Transform
    prototype._transform = args.transform
    if (args.flush) prototype._flush = args.flush
    return Through as unknown as ThroughConstructor
  }
}

export = through
