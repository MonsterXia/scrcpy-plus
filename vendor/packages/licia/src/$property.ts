// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import $safeEls = require('./$safeEls')

namespace $property {
  export interface IProperty {
    (element: $safeEls.El, value: string): void
    (element: $safeEls.El): string
  }
}

type Property = 'innerHTML' | 'textContent' | 'value'

function accessor(key: Property): $property.IProperty {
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
  text: accessor('textContent'),
  val: accessor('value'),
}

export = $property
