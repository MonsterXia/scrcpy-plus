// SPDX-License-Identifier: MIT
/// <reference lib="es2018.promise" />
/// <reference lib="es2015.core" />
/* module
 * callMode: legacy
 */
type AsyncCallback = (...args: any[]) => Promise<any>
type Hash = (...args: any[]) => any

// Coerce a custom object key once, before user code can change its conversion.
function propertyKey(value: any): string | symbol {
  if (typeof value === 'symbol') return value
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value)
  const holder = Object.defineProperty({}, value, { value: true })
  const names = Object.getOwnPropertyNames(holder)
  return names.length ? names[0] : Object.getOwnPropertySymbols(holder)[0]
}

const ownsKey = Object.prototype.hasOwnProperty

function singleton<F extends AsyncCallback>(fn: F, hashFn?: Hash): F
function singleton<F extends AsyncCallback>(fn: F): F {
  const hash: Hash = arguments[1] === undefined ? JSON.stringify : arguments[1]

  function run(this: unknown) {
    const active = run.cache
    const key = propertyKey(hash.apply(this, arguments as any))
    if (ownsKey.call(active, key)) return active[key]

    const pending = fn.apply(this, arguments as any).finally(() => {
      if (active[key] === pending) delete active[key]
    })
    if (key === '__proto__' && !ownsKey.call(active, key)) {
      if (Object.isExtensible(active)) {
        Object.defineProperty(active, key, {
          value: pending, writable: true, enumerable: true, configurable: true,
        })
      }
    } else {
      active[key] = pending
    }
    return pending
  }

  run.cache = {} as Record<PropertyKey, any>
  return run as unknown as F
}

export = singleton
