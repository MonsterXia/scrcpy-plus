// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.29.0
 */
import selector = require('./selector')
import each = require('./each')
import cmpVersion = require('./cmpVersion')

interface Options {
  important?: boolean
  inlineStyle?: boolean
  position?: number
}

// Based on the legacy css-priority algorithm (https://github.com/yibn2008/css-priority).
// Keep its pseudo-element list and inspect only the first selector group.
const pseudoElements = ['first-letter', 'last-letter', 'first-line', 'last-line', 'first-child', 'last-child', 'before', 'after']
function cssPriority(selectorText: string, options?: Options): number[]
function cssPriority(selectorText: string, ...[{ important = false, inlineStyle = false, position = 0 } = {}]: [Options?]): number[] {
  const priority = [important ? 1 : 0, inlineStyle ? 1 : 0, 0, 0, 0, position]
  each(selector.parse(selectorText)[0], ({ type, value }) => {
    if (type === 'id') priority[2]++
    else if (type === 'class' || type === 'attribute') priority[3]++
    else if (type === 'tag' && value !== '*') priority[4]++
    else if (type === 'pseudo') {
      if (pseudoElements.indexOf(value.replace(/:/g, '')) !== -1) priority[4]++
      else if (value.slice(0, 2) !== '::') priority[3]++
    }
  })
  return priority
}

namespace cssPriority {
  export function compare(p1: number[], p2: number[]): number {
    return cmpVersion(p1.join('.'), p2.join('.'))
  }
}

export = cssPriority
