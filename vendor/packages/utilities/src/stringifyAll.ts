// SPDX-License-Identifier: MIT
/* Stringify object into json with types.
 *
 * |Name   |Desc               |
 * |-------|-------------------|
 * |obj    |Object to stringify|
 * |options|Stringify options  |
 * |return |Stringified object |
 *
 * Available options:
 *
 * |Name              |Desc                     |
 * |------------------|-------------------------|
 * |unenumerable=false|Include unenumerable keys|
 * |symbol=false      |Include symbol keys      |
 * |accessGetter=false|Access getter value      |
 * |timeout=0         |Timeout of stringify     |
 * |depth=0           |Max depth of recursion   |
 * |ignore            |Values to ignore         |
 *
 * When time is out, all remaining values will all be "Timeout".
 *
 * ### parse
 *
 * Parse result string back to object.
 *
 * |Name  |Type           |
 * |------|---------------|
 * |obj   |String to parse|
 * |return|Result object  |
 */

/* example
 * stringifyAll(function test() {}); // -> '{"value":"function test() {}","type":"Function",...}'
 */

/* module
 * env: all
 * since: 1.5.5
 * callMode: legacy
 */

import allKeys = require('./allKeys')
import contain = require('./contain')
import create = require('./create')
import defineProp = require('./defineProp')
import difference = require('./difference')
import each = require('./each')
import endWith = require('./endWith')
import escapeJsStr = require('./escapeJsStr')
import filter = require('./filter')
import getProto = require('./getProto')
import isArrLike = require('./isArrLike')
import isMiniProgram = require('./isMiniProgram')
import isObj = require('./isObj')
import isPromise = require('./isPromise')
import keys = require('./keys')
import now = require('./now')
import pick = require('./pick')
import safeSet = require('./safeSet')
import toSrc = require('./toSrc')
import toStr = require('./toStr')
import type = require('./type')

type Key = string | symbol
type Fields = Record<string, any>
type References = Record<number, any>
type PropertyGroup = 'enumerable' | 'unenumerable' | 'symbol'

class VisitIndex {
    private readonly entries: Array<{ value: any, id: number }> = []

    get(value: any): { id: number } | undefined {
        for (const entry of this.entries) {
            if (entry.value === value) return entry
        }
    }

    set(value: any): number {
        const id = this.entries.length + 1
        this.entries.push({ value, id })
        return id
    }
}

interface Traversal {
    visitor: VisitIndex
    startTime: number
    timeout: number
    depth: number
    unenumerable: boolean
    symbol: boolean
    accessGetter: boolean
    ignore: any[]
}

function stringifyAll(obj: any, options?: {
    unenumerable?: boolean
    symbol?: boolean
    accessGetter?: boolean
    timeout?: number
    depth?: number
    ignore?: any[]
}): string
function stringifyAll(obj: any, ...[options = {}]: [options?: Partial<Traversal> & { curDepth?: number, self?: any }]): string {
    const {
        self, startTime = now(), timeout = 0, depth = 0, curDepth = 1,
        visitor = new VisitIndex(), unenumerable = false, symbol = false, accessGetter = false, ignore = [],
    } = options
    return encode(obj, { visitor, startTime, timeout, depth, unenumerable, symbol, accessGetter, ignore }, curDepth, self)
}

function quote(value: any): string {
    return '"' + escapeJsStr(value).replace(/\\'/g, "'").replace(/\t/g, '\\t') + '"'
}

function encode(value: any, state: Traversal, level: number, receiver?: any): string {
    const label = type(value, false)
    switch (label) {
        case 'String': return quote(toStr(value))
        case 'Boolean': return value ? 'true' : 'false'
        case 'Null': return 'null'
        case 'Undefined': return '{"type":"Undefined"}'
        case 'NaN': return '{"value":"NaN","type":"Number"}'
        case 'Number': {
            const number = toStr(value)
            return endWith(number, 'Infinity') ? '{"value":"' + number + '","type":"Number"}' : number
        }
        case 'Symbol': {
            let description = 'Symbol'
            try {
                description = toStr(value)
            } catch {
                // Some hosts cannot coerce a symbol to a description.
            }
            return '{"value":' + quote(toStr(description)) + ',"type":"Symbol"}'
        }
    }

    if (state.timeout && now() - state.startTime > state.timeout) return '"Timeout"'
    if (state.depth && level > state.depth) return '"{...}"'

    const previous = state.visitor.get(value)
    const fields = [
        previous ? '"reference":' + previous.id : '"id":' + state.visitor.set(value),
        '"type":"' + label + '"',
    ]
    if (endWith(label, 'Function')) fields.push('"value":' + quote(toSrc(value)))
    else if (label === 'RegExp') fields.push('"value":' + quote(toStr(value)))

    if (!previous) {
        const owner = receiver || value
        const nextLevel = level + 1
        const addGroup = (group: PropertyGroup, names: Key[]) => {
            if (names.length) fields.push(quote(group) + ':' + encodeProperties(names, owner, state, nextLevel))
        }
        const visible = keys(value)
        addGroup('enumerable', visible)
        if (state.unenumerable) {
            addGroup('unenumerable', difference(allKeys(value, { prototype: false, unenumerable: true }), visible))
        }
        if (state.symbol) {
            const names = allKeys(value, { prototype: false, symbol: true })
            addGroup('symbol', filter(names, key => typeof key === 'symbol') as symbol[])
        }
        const proto = getProto(value)
        if (proto && !contain(state.ignore, proto)) {
            fields.push('"proto":' + encode(proto, state, nextLevel, owner))
        }
    }

    return '{' + fields.join(',') + '}'
}

function encodeProperties(names: Key[], owner: any, state: Traversal, level: number): string {
    const fields: string[] = []
    for (const name of names) {
        const descriptor = Object.getOwnPropertyDescriptor(owner, name)
        const getter = descriptor && descriptor.get
        const setter = descriptor && descriptor.set
        let value: any = '(...)'
        if (state.accessGetter || !getter) {
            try {
                value = owner[name]
                if (contain(state.ignore, value)) continue
                if (isPromise(value)) value.catch(() => {})
            } catch (error: any) {
                value = error.message
            }
        }
        fields.push(quote(name) + ':' + encode(value, state, level))
        if (getter) fields.push(quote('get ' + toStr(name)) + ':' + encode(getter, state, level))
        if (setter) fields.push(quote('set ' + toStr(name)) + ':' + encode(setter, state, level))
    }
    return '{' + fields.join(',') + '}'
}

namespace stringifyAll {
    export function parse(str: string): any {
        const references: References = {}
        const result = decode(JSON.parse(str), references)
        each(references, obj => {
            for (const key of keys(obj)) {
                const property = obj[key]
                if (isObj(property) && property.reference && references[property.reference]) {
                    obj[key] = references[property.reference]
                }
            }
            const proto = getProto(obj)
            if (proto && proto.reference && references[proto.reference]) {
                prototypes.setPrototypeOf(obj, references[proto.reference])
            }
        })
        return result
    }
}

const prototypes = Object as ObjectConstructor & { setPrototypeOf(obj: object, proto: object): void }

function decode(record: any, references: References): any {
    if (!isObj(record) || record.reference) return record

    const { id, type: label, value, proto } = record
    if (label === 'Number') {
        if (value === 'Infinity') return Infinity
        if (value === '-Infinity') return -Infinity
        return NaN
    }
    if (label === 'Undefined') return undefined

    const obj = makePlaceholder(label, value, proto, references)
    const descriptors: PropertyDescriptorMap = {}
    if (record.enumerable) restoreGroup(record.enumerable, true, obj, descriptors, references)
    if (record.unenumerable) restoreGroup(record.unenumerable, false, obj, descriptors, references)
    defineProp(obj, descriptors)
    references[id] = obj
    return obj
}

function makePlaceholder(label: string, value: string, proto: any, references: References): any {
    if (label === 'Function') {
        const fn = function () {}
        fn.toString = () => value
        if (proto) prototypes.setPrototypeOf(fn, decode(proto, references))
        return fn
    }
    if (label === 'RegExp') {
        const delimiter = value.lastIndexOf('/')
        return new RegExp(value.slice(1, delimiter), value.slice(delimiter + 1))
    }
    if (label === 'Object') return create(proto ? decode(proto, references) : null)

    // Rebuild tagged values with inert constructors and the historical host-specific arity.
    const Placeholder = (isMiniProgram ? function () {} : function anonymous(_label: unknown) {}) as unknown as {
        new (): object
        prototype: any
    }
    if (proto) Placeholder.prototype = decode(proto, references)
    return new Placeholder()
}

function restoreGroup(
    fields: Fields, enumerable: boolean, obj: any, descriptors: PropertyDescriptorMap, references: References,
): void {
    let length: number | undefined
    if (enumerable && isArrLike(fields)) {
        length = fields.length
        delete fields.length
    }

    const ordinary: Fields = pick(fields, (value: any, key: string) => {
        const name = toStr(key)
        const accessor = /^(get|set) /.exec(name)
        if (!accessor) return true
        const target = name.slice(accessor[0].length)
        if (!fields[target]) return true
        const fn = decode(value, references)
        safeSet(descriptors, [target, accessor[1]], fn === 'Timeout' ? () => 'Timeout' : fn)
        return false
    })

    each(ordinary, (raw, key) => {
        const descriptor = descriptors[key] || {}
        if (!descriptor.get) {
            const value = decode(raw, references)
            if (enumerable) {
                obj[key] = value
            } else if (isObj(value) && value.reference) {
                const id = value.reference
                descriptor.get = () => references[id]
            } else {
                descriptor.value = value
            }
        }
        if (!enumerable) {
            descriptor.enumerable = false
            descriptors[key] = descriptor
        }
    })
    if (length) obj.length = length
}

export = stringifyAll
