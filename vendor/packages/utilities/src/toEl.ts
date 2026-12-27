// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
const doc = document
const context = typeof doc.createRange === 'function' && doc.body ? doc.createRange() : undefined
if (context) context.selectNode(doc.body)

const toEl: (str: string) => Element = context && typeof context.createContextualFragment === 'function'
  ? html => context.createContextualFragment(html).childNodes[0] as Element
  : html => {
      const body = doc.createElement('body')
      body.innerHTML = html
      return body.childNodes[0] as Element
    }

export = toEl
