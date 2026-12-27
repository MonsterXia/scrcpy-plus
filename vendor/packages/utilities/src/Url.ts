// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */
import Class = require('./Class')
import each = require('./each')
import extend = require('./extend')
import isBrowser = require('./isBrowser')
import isEmpty = require('./isEmpty')
import isObj = require('./isObj')
import query = require('./query')
import toArr = require('./toArr')
import toStr = require('./toStr')
import trim = require('./trim')
import type types = require('./types')

declare namespace Url {
  interface IUrl {
    protocol: string
    auth: string
    hostname: string
    hash: string
    query: any
    port: string
    pathname: string
    slashes: boolean
  }
}

interface Url extends Url.IUrl {
  setQuery(name: string, val: string | number): Url
  setQuery(query: types.PlainObj<string | number>): Url
  rmQuery(name: string | string[]): Url
  toString(): string
}

type Query = Record<string, string | string[]>
type QueryValues = types.PlainObj<string | number>

// This is a component splitter, not a URL validator or base-URL resolver.
function parse(url: string): Url.IUrl {
  const text = trim(url)
  const scheme = /^[a-z0-9.+-]+:/i.exec(text)?.[0] || ''
  const slashes = scheme !== '' && text.slice(scheme.length, scheme.length + 2) === '//'
  let pathStart = scheme.length
  let auth = ''
  let hostname = ''
  let port = ''

  if (slashes) {
    const authorityStart = scheme.length + 2
    const authorityAndRest = text.slice(authorityStart)
    const boundary = authorityAndRest.search(/[/?#]/)
    // With no following delimiter, Utilities reports the authority as the path too.
    pathStart = boundary < 0 ? authorityStart : authorityStart + boundary
    const authority = boundary < 0 ? authorityAndRest : authorityAndRest.slice(0, boundary)
    const userInfoEnd = authority.lastIndexOf('@')
    if (userInfoEnd >= 0) auth = decodeURIComponent(authority.slice(0, userInfoEnd))
    const host = authority.slice(userInfoEnd + 1)
    const numericSuffix = /:([0-9]*)$/.exec(host)
    hostname = numericSuffix ? host.slice(0, numericSuffix.index) : host
    port = numericSuffix ? numericSuffix[1] : ''
  }

  const hashStart = text.indexOf('#', pathStart)
  const contentEnd = hashStart < 0 ? text.length : hashStart
  const queryStart = text.indexOf('?', pathStart)
  const hasQuery = queryStart >= 0 && queryStart < contentEnd
  return {
    protocol: scheme.toLowerCase(),
    auth,
    hostname,
    hash: text.slice(contentEnd),
    query: hasQuery ? query.parse(text.slice(queryStart + 1, contentEnd)) : {},
    port,
    pathname: text.slice(pathStart, hasQuery ? queryStart : contentEnd) || '/',
    slashes,
  }
}

function stringify(object: Url.IUrl): string {
  let text = object.protocol + (object.slashes ? '//' : '')
  text += object.auth ? encodeURIComponent(object.auth) + '@' : ''
  text += object.hostname
  text += object.port ? ':' + object.port : ''
  text += object.pathname
  if (!isEmpty(object.query)) text += '?' + query.stringify(object.query)
  if (object.hash) text += object.hash
  return text
}

// Use the shared factory for callable construction, extension and enumerable methods.
const Url = Class({
  className: 'Url',
  initialize(this: Url, url?: string) {
    const source = url || (isBrowser ? window.location.href : '')
    extend(this, Url.parse(source || ''))
  },
  setQuery(this: Url, name: string | QueryValues, val?: string | number): Url {
    const target: Query = this.query
    if (!isObj(name)) target[name as string] = toStr(val)
    else each(name as QueryValues, (value, key) => { target[key] = toStr(value) })
    return this
  },
  rmQuery(this: Url, name: string | string[]): Url {
    const target: Query = this.query
    each(toArr(name), key => { delete target[key] })
    return this
  },
  toString(this: Url): string {
    return Url.stringify(this)
  },
}, { parse, stringify }) as unknown as {
  new(url?: string): Url
  prototype: Url
  parse(url: string): Url.IUrl
  stringify(object: Url.IUrl): string
}

export = Url
