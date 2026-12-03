// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.4
 * callMode: legacy
 */

import each = require('./each')
import endWith = require('./endWith')
import isArr = require('./isArr')
import isObj = require('./isObj')
import safeGet = require('./safeGet')
import safeSet = require('./safeSet')
import trim = require('./trim')

type Options = { section?: string; whitespace: boolean }
type Section = Record<string, any>
// Keep the INI grammar from the original adapter (https://github.com/npm/ini).
const header = /^\[([^\]]*)\]$/i
const assignment = /^([^=]+)(=(.*))?$/i
const comment = /^\s*[;#]/

function parse(ini: string): any {
    const root: Section = {}
    let current = root
    each(ini.split('\n'), raw => {
        const line = trim(raw)
        if (!line || line.match(comment)) return
        const section = line.match(header)
        if (section && section[1]) {
            current = safeGet(root, section[1]) || {}
            safeSet(root, section[1], current)
            return
        }
        const pair = line.match(assignment)
        if (!pair) return
        let name = trim(pair[1])
        let value: string | boolean | null = pair[2] ? trim(pair[3]) : true
        if (value === 'true') value = true
        else if (value === 'false') value = false
        else if (value === 'null') value = null

        if (endWith(name, '[]')) {
            name = name.substring(0, name.length - 2)
            if (!current[name]) current[name] = []
        }
        const old = current[name]
        if (isArr(old)) old.push(value)
        else current[name] = value
    })
    return root
}

function stringify(obj: any, options?: Options): string
function stringify(obj: any): string {
    const supplied: Options | undefined = arguments[1]
    const options: Partial<Options> = supplied === undefined ? {} : supplied
    const section = options.section
    const separator = options.whitespace ? ' = ' : '='
    const children: Array<{ key: string | number; value: any }> = []
    let output = ''

    each(obj, (value, key) => {
        if (isArr(value)) {
            each(value, item => { output += `${key}[]${separator}${item}\n` })
        } else if (isObj(value)) children.push({ key, value })
        else output += `${key}${separator}${value}\n`
    })
    if (section && output) output = `[${section}]\n` + output
    const prefix = section ? section + '.' : ''
    each(children, child => {
        const body = stringify(child.value, { section: prefix + child.key, whitespace: options.whitespace! })
        if (body) output += (output ? '\n' : '') + body
    })
    return output
}

const ini: {
    parse(ini: string): any
    stringify(obj: any, options?: Options): string
} = { parse, stringify }

export = ini
