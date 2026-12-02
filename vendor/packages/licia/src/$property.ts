// SPDX-License-Identifier: MIT
/// <reference lib="es2015.reflect" />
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

type Property = 'innerHTML' | 'textContent' | 'value'

function write(node: HTMLInputElement, key: Property, value: string): void {
  if (typeof Reflect === 'object' && Reflect.set) {
    Reflect.set(node, key, value)
    return
  }

  // ES5 hosts lack Reflect.set. Skip denied writes, but call a real setter
  // normally so errors raised by custom elements still reach the caller.
  let owner: object | null = node
  while (owner) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key)
    if (descriptor) {
      if (descriptor.set) descriptor.set.call(node, value)
      else if (descriptor.writable && (owner === node || Object.isExtensible(node))) node[key] = value
      return
    }
    owner = Object.getPrototypeOf(owner)
  }
  if (Object.isExtensible(node)) node[key] = value
}

function accessor(key: Property): $property.IProperty {
  function access(element: $safeEls.El): string
  function access(element: $safeEls.El, value: string): void
  function access(element: $safeEls.El, value?: string): string | void {
    const nodes = $safeEls(element) as HTMLInputElement[]
    if (!nodes[0]) return value === undefined ? '' : undefined
    if (value === undefined) return nodes[0][key] as string
    for (let index = 0, count = nodes.length; index < count; index++) {
      write(nodes[index], key, value)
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
