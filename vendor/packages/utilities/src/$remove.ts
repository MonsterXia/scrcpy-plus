// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')

// The published deep path has an unconstrained return type.
function $remove(element: $safeEls.El): any {
  const nodes = $safeEls(element)
  for (let index = 0, count = nodes.length; index < count; index++) {
    const node = nodes[index]
    if (node.parentNode) node.parentNode.removeChild(node)
  }
}

export = $remove
