// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import isArr = require('./isArr')
import isEmpty = require('./isEmpty')
import isObj = require('./isObj')
import map = require('./map')
import trim = require('./trim')

type Fields = Record<string, string | string[]>
type FieldKey = string | number

function parse(str: string): Fields {
  // A separator at the start belongs to the wrapper; later ones are data.
  const text = trim(str)
  const marker = text.charAt(0)
  const body = marker === '?' || marker === '#' || marker === '&' ? text.slice(1) : text
  const fields: Fields = {}
  for (const field of body.split('&')) {
    const separator = field.indexOf('=')
    const key = decodeURIComponent(separator < 0 ? field : field.slice(0, separator))
    const value = separator < 0 ? 'null' : decodeURIComponent(field.slice(separator + 1))
    const previous = Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined
    if (previous === undefined) {
      if (key === '__proto__') {
        Object.defineProperty(fields, key, { value, writable: true, enumerable: true, configurable: true })
      } else {
        fields[key] = value
      }
    }
    else if (isArr(previous)) previous.push(value)
    else fields[key] = [previous, value]
  }
  return fields
}

function stringify(object: any, repeatedKey?: FieldKey): string {
  // Utilities's collection traversal also covers sparse and non-Array array-likes.
  const fragments = map(object, (value: any, key: FieldKey): string => {
    if (isObj(value) && isEmpty(value)) return ''
    if (isArr(value)) return codec.stringify(value, key)
    return encodeURIComponent(repeatedKey || key) + '=' + encodeURIComponent(value)
  })
  const segments: string[] = []
  for (const fragment of fragments) {
    if (fragment.length > 0) segments.push(fragment)
  }
  return segments.join('&')
}

const codec = { parse, stringify }
const query: {
  parse(str: string): Record<string, string | string[]>
  stringify(object: any): string
} = codec

export = query
