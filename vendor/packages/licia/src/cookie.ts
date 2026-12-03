// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import decodeUriComponent = require('./decodeUriComponent')
import defaults = require('./defaults')
import isNum = require('./isNum')
import isUndef = require('./isUndef')

declare namespace cookie {
    interface IOptions {
        path?: string
        expires?: number
        domain?: string
        secure?: boolean
    }
    interface ICookie {
        get(key: string, options?: cookie.IOptions): string
        set(key: string, val: string, options?: cookie.IOptions): ICookie
        remove(key: string, options?: cookie.IOptions): ICookie
    }
}

type RuntimeOptions = Omit<cookie.IOptions, 'expires'> & { expires?: number | Date }
const defaultOptions = { path: '/' }

function readCookie(key?: string): string | Record<string, string> | undefined {
    const entries = document.cookie ? document.cookie.split('; ') : []
    const all = key ? undefined : {} as Record<string, string>
    for (const entry of entries) {
        const boundary = entry.indexOf('=')
        const name = decodeUriComponent(boundary < 0 ? entry : entry.slice(0, boundary))
        const value = decodeUriComponent(boundary < 0 ? '' : entry.slice(boundary + 1))
        if (key === name) return value
        if (all) all[name] = value
    }
    return all
}

function setCookie(key?: string, value?: string, options?: RuntimeOptions) {
    if (isUndef(value)) return readCookie(key)

    // Preserve mutations to the caller's options, including the Date conversion.
    const attrs = defaults(options || {}, defaultOptions) as RuntimeOptions
    if (isNum(attrs.expires)) {
        const date = new Date()
        date.setMilliseconds(date.getMilliseconds() + attrs.expires * 864e5)
        attrs.expires = date
    }
    const encodedValue = encodeURIComponent(value)
    document.cookie = [
        encodeURIComponent(key as string), '=', encodedValue,
        attrs.expires && '; expires=' + (attrs.expires as Date).toUTCString(),
        attrs.path && '; path=' + attrs.path,
        attrs.domain && '; domain=' + attrs.domain,
        attrs.secure ? '; secure' : '',
    ].join('')
    return cookie
}

// Read and write are arity/undefined-based aliases, despite their narrower declarations.
const cookie: cookie.ICookie = {
    get: setCookie as cookie.ICookie['get'],
    set: setCookie as cookie.ICookie['set'],
    remove(key, options) {
        const attrs = options || {}
        attrs.expires = -1
        return setCookie(key, '', attrs) as cookie.ICookie
    },
}
export = cookie
