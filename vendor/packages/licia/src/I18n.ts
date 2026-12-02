// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.23.0
 * callMode: legacy
 */
import Class = require('./Class')
import extend = require('./extend')
import isFn = require('./isFn')
import isStr = require('./isStr')
import safeGet = require('./safeGet')
import strTpl = require('./strTpl')
import type types = require('./types')

declare class I18n {
    constructor(locale: string, langs: types.PlainObj<any>)
    set(locale: string, lang: types.PlainObj<any>): void
    t(path: string | string[], data?: types.PlainObj<any>): string
    locale(locale: string): void
}

type Host = { _locale: string; _langs: types.PlainObj<any> }

// Class supplies the legacy prototype, callable constructor and static helpers.
const I18nConstructor = Class({
    initialize: function I18n(this: Host, locale: string, langs: types.PlainObj<any>) {
        this._locale = locale
        this._langs = langs
    },
    set(this: Host, locale: string, lang: types.PlainObj<any>) {
        // Keep the original language object and extend shallowly, including inherited keys.
        if (this._langs[locale]) extend(this._langs[locale], lang)
        else this._langs[locale] = lang
    },
    t(this: Host, path: string | string[], data?: types.PlainObj<any>): string {
        const language = this._langs[this._locale]
        // A missing language/key never selects another dictionary or echoes the key.
        if (!language) return ''
        const translation = safeGet(language, path)
        if (data && isStr(translation)) return strTpl(translation, data) || ''
        if (data && isFn(translation)) return translation(data) || ''
        return translation || ''
    },
    locale(this: Host, locale: string) {
        this._locale = locale
    },
}) as unknown as typeof I18n

type I18nConstructor = I18n
export = I18nConstructor
