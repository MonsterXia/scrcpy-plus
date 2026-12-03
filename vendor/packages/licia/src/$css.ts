// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import $safeEls = require('./$safeEls')
import each = require('./each')
import isNum = require('./isNum')
import isObj = require('./isObj')
import isStr = require('./isStr')
import kebabCase = require('./kebabCase')
import prefix = require('./prefix')
import types = require('./types')

function $css(element: $safeEls.El, name: string): string
function $css(element: $safeEls.El, name: string, val: string): void
function $css(element: $safeEls.El, properties: types.PlainObj<string | number>): void
function $css(element: $safeEls.El, name: string | types.PlainObj<string | number>, val?: string): string | void {
  const nodes = $safeEls(element) as HTMLElement[]
  if (val === undefined && isStr(name)) {
    const node = nodes[0]
    const style = node.style as unknown as types.PlainObj<string>
    return style[prefix(name)] || getComputedStyle(node).getPropertyValue(name)
  }

  const properties = isObj(name) ? name as types.PlainObj<string | number> : { [name as string]: val }
  each(nodes, node => {
    let rules = ';'
    each(properties, (value, property) => {
      const key = prefix.dash(property)
      const unit = isNum(value) && !/^(column-count|columns|font-weight|line-weight|opacity|z-index|zoom)$/.test(kebabCase(key)) ? 'px' : ''
      rules += key + ':' + value + unit + ';'
    })
    node.style.cssText += rules
  })
}

export = $css
