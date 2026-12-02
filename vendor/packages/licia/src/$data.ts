// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $attr = require('./$attr')
import $safeEls = require('./$safeEls')
import each = require('./each')
import isObj = require('./isObj')
import types = require('./types')

function $data(element: $safeEls.El, name: string, value: string): void
function $data(element: $safeEls.El, attributes: types.PlainObj<string>): void
function $data(element: $safeEls.El, name: string): string
function $data(element: $safeEls.El, name: string | types.PlainObj<string>, value?: string): string | void {
  if (isObj(name)) {
    const attributes: types.PlainObj<string> = {}
    each(name as types.PlainObj<string>, (entry, key) => { attributes['data-' + key] = entry })
    return $attr(element, attributes)
  }
  const attribute = 'data-' + name
  return value === undefined ? $attr(element, attribute) : $attr(element, attribute, value)
}

export = $data
