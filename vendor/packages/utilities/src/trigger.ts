// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import isStr = require('./isStr')
import defaults = require('./defaults')
import extend = require('./extend')

const eventDefaults = { bubbles: true, cancelable: true }

function trigger(el: Element | Document, type: string, options?: any): void
function trigger(type: string, options?: any): void
function trigger(el: Element | Document | string, type?: any, options?: any): void {
  if (isStr(el)) {
    options = type
    type = el
    el = document
  }
  const fields = options || {}
  defaults(fields, eventDefaults)
  const event = document.createEvent('Event')
  event.initEvent(type, fields.bubbles, fields.cancelable)
  delete fields.bubbles
  delete fields.cancelable
  extend(event, fields)
  el.dispatchEvent(event)
}

export = trigger
