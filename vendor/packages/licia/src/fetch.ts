// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: browser
 * test: node
 * callMode: legacy
 */
import defaults = require('./defaults')
import each = require('./each')
import has = require('./has')
import noop = require('./noop')
import root = require('./root')
import type types = require('./types')

interface Options {
  method?: string
  timeout?: number
  headers?: types.PlainObj<string>
  body?: any
}

declare namespace fetch {
  interface IResult {
    ok: boolean
    status: number
    statusText: string
    url: string
    clone(): IResult
    text(): Promise<string>
    json(): Promise<any>
    xml(): Promise<Document | null>
    blob(): Promise<Blob>
    headers: {
      keys(): string[]
      entries(): Array<string[]>
      get(name: string): string
      has(name: string): boolean
    }
  }
}

const PromiseCtor: PromiseConstructor = root.Promise

function responseHeaders(raw: string): fetch.IResult['headers'] {
  const names: string[] = []
  const entries: string[][] = []
  const values: Record<string, string> = {}
  const line = /^(.*?):\s*([\s\S]*?)$/gm
  // Calling the header string's method preserves the onload error for null headers.
  raw.replace(line, (_, key: string, value: string) => {
    const name = key.toLowerCase()
    names.push(name)
    entries.push([name, value])
    const previous = values[name]
    values[name] = previous ? previous + ',' + value : value
    return ''
  })
  return {
    keys() { return names },
    entries() { return entries },
    get(name) { return values[name.toLowerCase()] },
    has(name) { return has(values, name) },
  }
}

function response(xhr: XMLHttpRequest): fetch.IResult {
  const headers = responseHeaders(xhr.getAllResponseHeaders())
  return {
    ok: xhr.status >= 200 && xhr.status < 400,
    status: xhr.status,
    statusText: xhr.statusText,
    url: xhr.responseURL,
    clone() { return response(xhr) },
    text() { return PromiseCtor.resolve(xhr.responseText) },
    json() { return PromiseCtor.resolve(xhr.responseText).then(JSON.parse) },
    xml() { return PromiseCtor.resolve(xhr.responseXML) },
    blob() { return PromiseCtor.resolve(new Blob([xhr.response])) },
    headers,
  }
}

function fetch(url: string, options?: Options): Promise<fetch.IResult> {
  const request = defaults((options || {}) as Options & { credentials?: unknown }, runtime.setting)
  return new PromiseCtor((resolve, reject) => {
    const xhr = request.xhr()
    const { headers, body, timeout } = request
    xhr.withCredentials = request.credentials == 'include'
    xhr.onload = () => {
      // This facade historically did not retain the timer handle.
      clearTimeout(undefined)
      resolve(response(xhr))
    }
    xhr.onerror = reject
    xhr.open(request.method, url, true)
    each(headers, (value, name) => xhr.setRequestHeader(name, value))
    if (timeout > 0) setTimeout(() => {
      xhr.onload = noop
      xhr.abort()
      reject(new Error('timeout'))
    }, timeout)
    xhr.send(body)
  })
}

const defaultSettings = {
  method: 'GET', headers: {} as types.PlainObj<string>, timeout: 0,
  xhr() { return new XMLHttpRequest() },
}
const runtime = fetch as typeof fetch & { setting: typeof defaultSettings }
runtime.setting = defaultSettings

export = fetch
