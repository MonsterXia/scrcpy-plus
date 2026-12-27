// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import defaults = require('./defaults')
import loadJs = require('./loadJs')
import noop = require('./noop')
import query = require('./query')
import uniqId = require('./uniqId')
import type types = require('./types')

declare const UTILITY_TEST_FALLBACK: boolean
interface Options {
  url: string
  data?: any
  success?: types.AnyFn
  param?: string
  name?: string
  error?: types.AnyFn
  complete?: types.AnyFn
  timeout?: number
}

function withCallback(url: string, data: Record<string, unknown>, parameter: string, name: string): string {
  data[parameter] = name
  const search = query.stringify(data)
  return url + (url.indexOf('?') < 0 ? '?' : '&') + search
}

function jsonp(options: Options): void {
  const config = defaults(options, runtime.settings)
  const name = config.name || uniqId('jsonp')
  const { param, timeout, error, success, complete, data, url } = config
  const callbacks = window as unknown as Record<string, (payload: unknown) => void>
  let expired = false
  const timer = timeout > 0 ? setTimeout(() => {
    expired = true
    error(new Error('Timeout'))
    complete()
  }, timeout) : undefined

  // Script completion and invocation of the global callback are separate events.
  callbacks[name] = function (payload) {
    success(payload)
    complete()
    callbacks[name] = noop
  }
  const source = UTILITY_TEST_FALLBACK ? url : withCallback(url, data, param, name)
  loadJs(source, (loaded: boolean) => {
    if (expired) return
    if (timer) clearTimeout(timer)
    if (!loaded) {
      error(new Error())
      complete()
    }
  })
}

const defaultSettings = {
  data: {} as Record<string, unknown>, param: 'callback',
  success: noop as types.AnyFn, error: noop as types.AnyFn, complete: noop as types.AnyFn, timeout: 0,
}
const runtime = jsonp as typeof jsonp & { settings: typeof defaultSettings }
runtime.settings = defaultSettings

export = jsonp
