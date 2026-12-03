// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
type Callback = (...args: any[]) => any

function debounce<F extends Callback>(fn: F, wait: number): F
function debounce<F extends Callback>(fn: F, wait: number, keepFirst?: boolean): F {
  let timer: ReturnType<typeof setTimeout> | null | undefined
  return function (this: unknown) {
    if (keepFirst && timer) return
    if (!keepFirst) clearTimeout(timer!)
    const args = arguments
    timer = setTimeout(() => {
      timer = null
      fn.apply(this, args as any)
    }, wait)
  } as F
}

export = debounce
