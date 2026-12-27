// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import $safeEls = require('./$safeEls')
import each = require('./each')
import isStr = require('./isStr')
import some = require('./some')
import toArr = require('./toArr')

function tokens(name: string | string[]): string[] {
  return isStr(name) ? name.split(/\s+/) : toArr(name)
}

const $class = {
  add(element: $safeEls.El, name: string | string[]): void {
    const nodes = $safeEls(element)
    const requested = tokens(name)
    each(nodes, node => {
      // Membership is measured before the group is appended, including when
      // callers repeat a new token within one request.
      const additions: string[] = []
      each(requested, token => {
        if (!$class.has(node, token)) additions.push(token)
      })
      if (additions.length) {
        node.className += (node.className ? ' ' : '') + additions.join(' ')
      }
    })
  },
  has(element: $safeEls.El, name: string): boolean {
    const nodes = $safeEls(element)
    const boundary = new RegExp('(^|\\s)' + name + '(\\s|$)')
    return some(nodes, node => boundary.test(node.className))
  },
  toggle(element: $safeEls.El, name: string): void {
    each($safeEls(element), node => {
      if ($class.has(node, name)) $class.remove(node, name)
      else $class.add(node, name)
    })
  },
  remove(element: $safeEls.El, name: string): void {
    const nodes = $safeEls(element)
    const requested = tokens(name)
    each(nodes, node => each(requested, token => node.classList.remove(token)))
  },
}

export = $class
