// SPDX-License-Identifier: MIT
/// <reference lib="es2015.proxy" />
/// <reference lib="es2015.symbol.wellknown" />
/// <reference lib="es2017.object" />
/* module
 * env: node
 * since: 1.31.0
 * callMode: legacy
 */
import stackTrace = require('./stackTrace')
import splitPath = require('./splitPath')
import startWith = require('./startWith')
import endWith = require('./endWith')
import defineProp = require('./defineProp')
import isStr = require('./isStr')
import has = require('./has')
import objToStr = require('./objToStr')
import unique = require('./unique')
import keys = require('./keys')
import isArr = require('./isArr')

declare function require(id: 'path'): { join(...segments: string[]): string }
declare const module: { filename: string }
const path = require('path')

type Importer<T> = (moduleId: string) => T

function callerDirectory(): string {
    for (const frame of stackTrace()) {
        const filename = frame.getFileName()
        if (filename !== module.filename) return splitPath(filename).dir
    }
    return ''
}

const lazyImport = function exports<T>(importFn: (moduleId: string) => T, dirname?: string): (moduleId: string) => T {
    return function (moduleId) {
        if (startWith(moduleId, './') || startWith(moduleId, '../')) {
            dirname = dirname || callerDirectory()
            moduleId = path.join(dirname, moduleId)
        }

        const cache = (importFn as Importer<T> & { cache?: Record<string, unknown> }).cache
        if (cache) {
            if (cache[moduleId]) return importFn(moduleId)
            const jsId = `${moduleId}.js`
            if (!endWith(moduleId, '.js') && cache[jsId]) return importFn(jsId)
        }
        return defer(() => importFn(moduleId)) as unknown as T
    }
}

function descriptor(configurable: boolean, enumerable: boolean, writable: boolean, value: unknown): PropertyDescriptor {
    return { configurable, enumerable, writable, value }
}

type NativeConstruct = (ctor: Function, args: any[]) => object
let fallbackConstruct: NativeConstruct | undefined

function defer(load: () => any): Function {
    // The ordinary sloppy function supplies non-configurable caller/arguments keys.
    const target = function () {}
    let boxed: any
    function activate(): void {
        if (boxed) return
        const value = load()
        // Publish the boxed value first, even if adding its properties subsequently fails.
        boxed = Object(value)
        const valueOf = isStr(value) ? () => String(value.valueOf()) : () => Number(value.valueOf())
        defineProp(boxed, 'valueOf', descriptor(false, false, true, valueOf))
        defineProp(boxed, 'toString', descriptor(false, false, true, () => String(value.toString())))
        if (!has(boxed, Symbol.toStringTag as unknown as string)) {
            const tag = objToStr(value).slice(8, -1)
            Object.defineProperty(boxed, Symbol.toStringTag, { configurable: true, get() { return tag } })
        }
    }

    return new Proxy(target, {
        get(_, prop) {
            activate()
            return boxed[prop]
        },
        set(_, prop, value) {
            activate()
            boxed[prop] = value
            return true
        },
        has(_, prop) {
            activate()
            return prop in boxed
        },
        construct(_, args) {
            activate()
            // Construct the export itself, ignoring the proxy's newTarget.
            if (typeof Reflect === 'object' && Reflect && typeof Reflect.construct === 'function') {
                return Reflect.construct(boxed, args)
            }
            // This Node-only fallback is the original native spread form.
            // The fixed source contains no user text and does not read the
            // export's name, length or bind method before construction.
            fallbackConstruct ||= new Function('Ctor', 'args', 'return new Ctor(...args)') as NativeConstruct
            return fallbackConstruct(boxed, args)
        },
        apply(_, receiver, args) {
            activate()
            return boxed.apply(receiver, args)
        },
        ownKeys() {
            activate()
            const descriptors = Object.getOwnPropertyDescriptors(boxed)
            const exported = keys(descriptors).filter(key => key !== 'valueOf' && key !== 'toString')
            const fixed: (string | symbol)[] = ['arguments', 'caller', 'prototype', 'name', 'length', Symbol.toStringTag]
            return unique(fixed.concat(exported))
        },
        getOwnPropertyDescriptor(_, prop) {
            // Unlike the other traps, the old descriptor lookup did not activate the proxy.
            if (has(boxed, prop as string)) {
                if (isArr(boxed) && prop === 'length') {
                    return { configurable: true, enumerable: false, writable: true }
                }
                const found = Object.getOwnPropertyDescriptor(boxed, prop)!
                // Preserve the literal `prop` check when mirroring a descriptor onto the target.
                if (!found.configurable && !(target as typeof target & { prop?: unknown }).prop) {
                    defineProp(target, prop as string, found)
                }
                return found
            }
            switch (prop) {
                case 'arguments':
                case 'caller': return descriptor(false, false, false, null)
                case 'prototype': return descriptor(false, false, true, null)
                case 'length': return descriptor(true, false, false, 0)
                case 'name': return descriptor(true, false, false, '')
                default: return { configurable: true, enumerable: true, writable: true }
            }
        },
    })
}

export = lazyImport
