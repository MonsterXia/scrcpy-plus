// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')
import each = require('./each')
import isObj = require('./isObj')
import isStr = require('./isStr')
import toArr = require('./toArr')
import types = require('./types')

function $attr(element: $safeEls.El, name: string, value: string): void
function $attr(element: $safeEls.El, attributes: types.PlainObj<string>): void
function $attr(element: $safeEls.El, name: string): string
function $attr(element: $safeEls.El, name: string | types.PlainObj<string>, value?: string): string | void {
  const nodes = $safeEls(element)
  if (value === undefined && isStr(name)) return nodes[0].getAttribute(name) as string
  const attributes = isObj(name) ? name as types.PlainObj<string> : { [name as string]: value }
  each(nodes, node => {
    each(attributes, (entry, key) => node.setAttribute(key, entry as string))
  })
}

namespace $attr {
  export function remove(element: $safeEls.El, name: string): void {
    const targets = $safeEls(element)
    const names = toArr(name)
    each(targets, target => each(names, key => target.removeAttribute(key)))
  }
}

export = $attr
