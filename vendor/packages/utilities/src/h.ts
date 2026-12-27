// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $class = require('./$class')
import $css = require('./$css')
import each = require('./each')
import isEl = require('./isEl')
import isFn = require('./isFn')
import isStr = require('./isStr')
import types = require('./types')

function h(tag: string, attrs?: types.PlainObj<any>, ...child: Array<string | HTMLElement>): HTMLElement {
  const parts = tag.split(/(?=[.#])/)
  const first = parts[0] || ''
  const element = document.createElement(first && !/^[.#]/.test(first) ? parts.shift()! : 'div')
  const classes: string[] = []
  let id = ''
  for (const part of parts) {
    if (part.charAt(0) === '#') id = part.slice(1)
    if (part.charAt(0) === '.') classes.push(part.slice(1))
  }
  if (id) element.setAttribute('id', id)
  $class.add(element, classes)

  if (isStr(attrs) || isEl(attrs)) {
    child.unshift(attrs as HTMLElement | string)
    attrs = undefined
  }
  for (const value of child) {
    if (isStr(value)) element.appendChild(document.createTextNode(value))
    else if (isEl(value)) element.appendChild(value)
  }
  if (attrs) {
    each(attrs, (value, name) => {
      if (isStr(value)) element.setAttribute(name, value)
      else if (isFn(value) && name.slice(0, 2) === 'on') element.addEventListener(name.slice(2), value as EventListener, false)
      else if (name === 'style') $css(element, value)
    })
  }
  return element
}

export = h
