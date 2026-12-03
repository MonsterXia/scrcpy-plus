// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import $safeEls = require('./$safeEls')

const defaults: { [tag: string]: string } = Object.create(null)

function displayFor(tag: string): string {
  if (!defaults[tag]) {
    const probe = document.createElement(tag)
    document.documentElement.appendChild(probe)
    try {
      const display = getComputedStyle(probe).getPropertyValue('display')
      defaults[tag] = display === 'none' ? 'block' : display
    } finally {
      probe.parentNode?.removeChild(probe)
    }
  }
  return defaults[tag]
}

function $show(element: $safeEls.El): void {
  const nodes = $safeEls(element)
  for (let index = 0, count = nodes.length; index < count; index++) {
    const node = nodes[index] as HTMLElement
    if (getComputedStyle(node).getPropertyValue('display') === 'none') {
      node.style.display = displayFor(node.nodeName)
    }
  }
}

export = $show
