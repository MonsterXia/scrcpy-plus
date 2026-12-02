// SPDX-License-Identifier: MIT
type Callback = (...args: any[]) => any

function delay(fn: Callback, wait: number, ...args: any[]): void
function delay(...[fn, wait, ...args]: [Callback, number, ...any[]]) {
  return setTimeout(() => fn.apply(null, args), wait)
}

export = delay
