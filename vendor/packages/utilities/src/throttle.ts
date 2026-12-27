// SPDX-License-Identifier: MIT
import debounce = require('./debounce')

type Callback = (...args: any[]) => any

function throttle<F extends Callback>(fn: F, wait: number): F {
  // debounce's third runtime argument retains the first call in each interval.
  const schedule = debounce as (fn: F, wait: number, keepFirst: boolean) => F
  return schedule(fn, wait, true)
}

export = throttle
