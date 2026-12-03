// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import Class = require('./Class')
import each = require('./each')
import isStr = require('./isStr')
import mergeArr = require('./mergeArr')
import type types = require('./types')

type Selector = string | Element | Document

interface Select {
  find(selector: string): Select
  each(fn: types.AnyFn): Select
}

interface Selection extends Select {
  [index: number]: Element | Document
  length: number
}

// $ augments this same prototype. Class also preserves the historical runtime
// constructor, initialization hooks and subclass helpers.
const Selection = Class({
  className: 'Select',
  initialize(this: Selection, selector?: Selector) {
    this.length = 0
    if (!selector) return this
    if (isStr(selector)) return root.find(selector)
    if (selector.nodeType) {
      this[0] = selector
      this.length = 1
    }
  },
  find(this: Selection, selector: string): Select {
    const result = new Selection()
    this.each(function (this: Element | Document) {
      // Each root contributes in query order, including overlapping matches.
      mergeArr(result, this.querySelectorAll(selector))
    })
    return result
  },
  each(this: Selection, fn: types.AnyFn): Select {
    each(this, (node, index) => { fn.call(node, index, node) })
    return this
  },
}) as unknown as { new(selector?: Selector): Selection; prototype: Selection }

const root = new Selection(document)
const Select: { new(selector: Selector): Select; prototype: Select } = Selection

export = Select
