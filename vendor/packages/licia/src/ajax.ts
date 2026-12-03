// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * test: node
 * callMode: legacy
 */
import defaults = require('./defaults')
import isFn = require('./isFn')
import isObj = require('./isObj')
import noop = require('./noop')
import query = require('./query')
import type types = require('./types')

type RequestData = string | {}
interface Options {
  type?: string
  url: string
  data?: RequestData
  dataType?: string
  contentType?: string
  success?: types.AnyFn
  error?: types.AnyFn
  complete?: types.AnyFn
  timeout?: number
}
const form = 'application/x-www-form-urlencoded'

function readResponse(xhr: XMLHttpRequest, dataType: string): unknown {
  const text = xhr.responseText
  if (dataType === 'xml') return xhr.responseXML
  if (dataType === 'json') {
    // An invalid JSON response still succeeds with the unparsed text.
    try { return JSON.parse(text) } catch { return text }
  }
  return text
}

function ajax(options: Options): XMLHttpRequest {
  const request = defaults(options, runtime.setting)
  let { type, url, data, dataType, success, error, timeout, complete } = request
  const xhr = request.xhr()
  let timer: number | undefined
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4) return
    clearTimeout(timer)
    const status = xhr.status
    if (status === 304 || (status >= 200 && status < 300)) success(readResponse(xhr, dataType), xhr)
    else error(xhr)
    complete(xhr)
  }

  if (type === 'GET') {
    const search = query.stringify(data)
    if (search) url += (url.indexOf('?') < 0 ? '?' : '&') + search
  } else if (request.contentType === form) {
    if (isObj(data)) data = query.stringify(data)
  } else if (request.contentType === 'application/json') {
    if (isObj(data)) data = JSON.stringify(data)
  }
  xhr.open(type, url, true)
  xhr.setRequestHeader('Content-Type', request.contentType)
  if (timeout > 0) {
    timer = setTimeout(() => {
      xhr.onreadystatechange = noop
      xhr.abort()
      error(xhr, 'timeout')
      complete(xhr)
    }, timeout)
  }
  xhr.send(type === 'GET' ? null : data as XMLHttpRequestBodyInit | Document | null | undefined)
  return xhr
}

const defaultSettings = {
  type: 'GET', success: noop as types.AnyFn, error: noop as types.AnyFn, complete: noop as types.AnyFn,
  dataType: 'json', contentType: form, data: {} as RequestData,
  xhr() { return new XMLHttpRequest() }, timeout: 0,
}
const runtime = ajax as typeof ajax & { setting: typeof defaultSettings }
runtime.setting = defaultSettings

type Shortcut = [url: string, success: types.AnyFn, dataType?: string] |
  [url: string, data: RequestData, success: types.AnyFn, dataType?: string]

function shortcut(args: Shortcut, post: boolean): XMLHttpRequest {
  const [url, first, second, third] = args
  const options: Options = isFn(first)
    ? { url, data: {}, success: first as types.AnyFn, dataType: second as string | undefined }
    : { url, data: first, success: second as types.AnyFn | undefined, dataType: third }
  if (post) options.type = 'POST'
  return ajax(options)
}

namespace ajax {
  export function get(url: string, data: RequestData, success: types.AnyFn, dataType?: string): XMLHttpRequest
  export function get(url: string, success: types.AnyFn, dataType?: string): XMLHttpRequest
  export function get(...args: Shortcut): XMLHttpRequest { return shortcut(args, false) }
  export function post(url: string, data: RequestData, success: types.AnyFn, dataType?: string): XMLHttpRequest
  export function post(url: string, success: types.AnyFn, dataType?: string): XMLHttpRequest
  export function post(...args: Shortcut): XMLHttpRequest { return shortcut(args, true) }
}

export = ajax
