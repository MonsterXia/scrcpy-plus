// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import each = require('./each')
import isStr = require('./isStr')
import isArr = require('./isArr')
import isObj = require('./isObj')
import contain = require('./contain')
import toArr = require('./toArr')

const doc = document

function meta(): {}
function meta(key: string): string
function meta(keys: string[]): {}
function meta(key: any, value: any): void
function meta(pairs: {}): void
function meta(name?: any, content?: any): {} | string | null | void {
  if (isStr(name) && content === undefined) return selectMeta(name)?.getAttribute('content')
  if (name === undefined || isArr(name)) {
    const pairs: Record<string, string> = {}
    each(doc.querySelectorAll('meta'), element => {
      const key = element.getAttribute('name')
      const value = element.getAttribute('content')
      if (key && value && (name === undefined || contain(name, key))) pairs[key] = value
    })
    return pairs
  }

  let pairs: Record<string, any> = name
  if (!isObj(name)) {
    pairs = {}
    pairs[name] = content
  }
  each(pairs, (value, key) => {
    const existing = selectMeta(key)
    if (existing) {
      existing.setAttribute('content', value)
    } else {
      const element = doc.createElement('meta')
      element.setAttribute('name', key)
      element.setAttribute('content', value)
      doc.head.appendChild(element)
    }
  })
}

namespace meta {
  export function remove(nameList: string | string[]): void {
    each(toArr(nameList), name => {
      const element = selectMeta(name)
      if (element) element.parentNode?.removeChild(element)
    })
  }
}

function selectMeta(name: string): HTMLMetaElement | null {
  const elements = doc.querySelectorAll<HTMLMetaElement>('meta[name]')
  for (let i = 0; i < elements.length; i++) {
    if (elements[i].getAttribute('name') === name) return elements[i]
  }
  return null
}

export = meta
