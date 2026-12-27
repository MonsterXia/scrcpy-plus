// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')
import isStr = require('./isStr')

namespace $insert {
  export type IInsert = (element: $safeEls.El, content: string | Element) => void
}

function at(position: InsertPosition, place: (target: Element, child: Element) => void): $insert.IInsert {
  return (element, content) => {
    const targets = $safeEls(element)
    for (let index = 0, count = targets.length; index < count; index++) {
      const target = targets[index]
      if (isStr(content)) target.insertAdjacentHTML(position, content)
      else place(target, content)
    }
  }
}

const $insert = {
  before: at('beforebegin', (target, child) => target.parentNode?.insertBefore(child, target)),
  after: at('afterend', (target, child) => target.parentNode?.insertBefore(child, target.nextSibling)),
  append: at('beforeend', (target, child) => target.appendChild(child)),
  prepend: at('afterbegin', (target, child) => target.prepend(child)),
}

export = $insert
