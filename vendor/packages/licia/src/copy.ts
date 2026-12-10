// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import types = require('./types')

function copy(text: string, cb?: types.AnyFn): void {
  const field = document.createElement('textarea')
  const body = document.body
  const style = field.style
  style.fontSize = '12pt'
  style.border = '0'
  style.padding = '0'
  style.margin = '0'
  style.position = 'absolute'
  style.left = '-9999px'
  field.value = text
  body.appendChild(field)
  field.setAttribute('readonly', '')
  field.select()
  field.setSelectionRange(0, text.length)
  try {
    if (!document.execCommand('copy')) throw new Error('Clipboard write failed')
    if (cb) cb()
  } catch (error) {
    if (cb) cb(error)
  } finally {
    body.removeChild(field)
  }
}

export = copy
