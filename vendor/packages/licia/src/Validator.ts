// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import Class = require('./Class')
import isBool = require('./isBool')
import isFn = require('./isFn')
import isNum = require('./isNum')
import isStr = require('./isStr')
import isUndef = require('./isUndef')
import keys = require('./keys')
import safeGet = require('./safeGet')
import type types = require('./types')

declare class Validator {
    constructor(options: types.PlainObj<any>)
    validate(object: any): string | boolean
    static plugins: any
    static addPlugin(name: string, plugin: types.AnyFn): void
}

type Host = {
    _options: types.PlainObj<any>
    _optKeys: string[]
    _validateVal(value: unknown, rules: any, field: string): any
}
type Plugin = (value: unknown, field: string, config: any) => string | boolean

function checkType(check: (value: unknown) => boolean, type: string): Plugin {
    return (value, field, enabled) => !enabled || isUndef(value) || check(value) || field + ' should be a ' + type
}

const ValidatorConstructor = Class({
    className: 'Validator',
    initialize(this: Host, options: types.PlainObj<any>) {
        this._options = options
        this._optKeys = keys(options)
    },
    validate(this: Host, object: any) {
        const input = object || {}
        const options = this._options
        const fields = this._optKeys
        for (let index = 0, length = fields.length; index < length; index++) {
            const field = fields[index]
            const result = this._validateVal(safeGet(input, field), options[field], field)
            if (result !== true) return result
        }
        return true
    },
    _validateVal(value: unknown, rules: any, field: string) {
        const plugins = ValidatorConstructor.plugins
        if (isFn(rules)) return rules(value)

        for (const name of keys(rules)) {
            const config = rules[name]
            const customResult = isFn(config) ? config(value, field) : true
            // A plugin for the same rule supplies the final result.
            const plugin = plugins[name]
            const result = plugin ? plugin(value, field, config) : customResult
            if (result !== true) return result
        }
        return true
    },
}, {
    plugins: {
        required(value: unknown, field: string, enabled: unknown) {
            return !enabled || !isUndef(value) || field + ' is required'
        },
        number: checkType(isNum, 'number'),
        boolean: checkType(isBool, 'boolean'),
        string: checkType(isStr, 'string'),
        regexp(value: unknown, field: string, pattern: RegExp) {
            return !isStr(value) || pattern.test(value) || field + ' should match given regexp ' + pattern.toString()
        },
    },
    addPlugin(name: string, plugin: types.AnyFn) {
        ValidatorConstructor.plugins[name] = plugin
    },
}) as unknown as typeof Validator

type ValidatorConstructor = Validator
export = ValidatorConstructor
