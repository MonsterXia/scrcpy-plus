// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
type Callback = (...args: any[]) => any

const ownsKey = Object.prototype.hasOwnProperty

function memoize(fn: Callback, hashFn?: Callback): Callback {
  function cached(this: unknown, first?: any) {
    const target = cached.cache
    const key = '' + (hashFn ? hashFn.apply(this, arguments as any) : first)
    if (!ownsKey.call(target, key)) {
      const value = fn.apply(this, arguments as any)
      if (key === '__proto__') {
        Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true })
      } else {
        target[key] = value
      }
    }
    return target[key]
  }

  cached.cache = {} as Record<string, any>
  return cached
}

export = memoize
