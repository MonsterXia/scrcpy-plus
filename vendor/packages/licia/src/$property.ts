// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')

namespace $property {
  export interface IProperty {
    (element: $safeEls.El, value: string): void
    (element: $safeEls.El): string
  }
}

function accessor(key: 'innerHTML' | 'textContent' | 'value'): $property.IProperty {
  function access(element: $safeEls.El): string
  function access(element: $safeEls.El, value: string): void
  function access(element: $safeEls.El, value?: string): string | void {
    const nodes = $safeEls(element) as HTMLInputElement[]
    if (!nodes[0]) return value === undefined ? '' : undefined
    if (value === undefined) return nodes[0][key] as string
    for (let index = 0, count = nodes.length; index < count; index++) {
      nodes[index][key] = value
    }
  }
  return access
}

const $property = {
  html: accessor('innerHTML'),
  val: accessor('value'),
  text: accessor('textContent'),
}

export = $property
