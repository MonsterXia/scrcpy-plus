// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')
import delegate = require('./delegate')
import each = require('./each')
import types = require('./types')

interface Events {
  on(element: $safeEls.El, event: string, selector: string, handler: types.AnyFn): void
  on(element: $safeEls.El, event: string, handler: types.AnyFn): void
  off(element: $safeEls.El, event: string, selector: string, handler: types.AnyFn): void
  off(element: $safeEls.El, event: string, handler: types.AnyFn): void
}

function subscription(action: 'add' | 'remove'): Events['on'] {
  return (element, event, filter: string | types.AnyFn, callback?: types.AnyFn) => {
    const listener = callback === undefined ? filter as types.AnyFn : callback
    // The delegated API also accepts undefined for a direct listener.
    const selector = callback === undefined ? undefined : filter
    each($safeEls(element), node => delegate[action](node, event, selector as string, listener))
  }
}

const $event: Events = { on: subscription('add'), off: subscription('remove') }
export = $event
