// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import Enum = require('./Enum')
import clone = require('./clone')
import isNum = require('./isNum')
import isStr = require('./isStr')
import toArr = require('./toArr')

declare class Logger extends Emitter {
    name: string
    formatter(type: string, argList: any[]): any[]
    constructor(name: string, level?: string | number)
    setLevel(level: string | number): Logger
    getLevel(): number
    trace(...args: any[]): Logger
    debug(...args: any[]): Logger
    info(...args: any[]): Logger
    warn(...args: any[]): Logger
    error(...args: any[]): Logger
    static level: Enum
}

type Level = 'trace' | 'debug' | 'info' | 'warn' | 'error'
type Host = Logger & {
    _level: number
    _log(type: Level, args: ArrayLike<unknown>): Logger
    callSuper(parent: unknown, name: string, args: ArrayLike<unknown>): void
}
const legacyEmitter = Emitter as typeof Emitter & { extend(methods: object, statics: object): typeof Logger }
const LoggerConstructor = legacyEmitter.extend({
    initialize: function Logger(this: Host, name: string, level?: string | number) {
        this.name = name
        this.setLevel(level === undefined ? LoggerConstructor.level.DEBUG : level)
        this.callSuper(Emitter, 'initialize', arguments)
    },
    setLevel(this: Host, level: string | number) {
        if (isStr(level)) {
            const named = LoggerConstructor.level[level.toUpperCase()]
            // An existing compatibility quirk: the string TRACE maps to zero
            // and is ignored, although numeric zero sets the threshold.
            if (named) this._level = named
        } else if (isNum(level)) {
            this._level = level
        }
        return this
    },
    getLevel(this: Host) { return this._level },
    formatter(_type: string, args: unknown[]) { return args },
    trace(this: Host) { return this._log('trace', arguments) },
    debug(this: Host) { return this._log('debug', arguments) },
    info(this: Host) { return this._log('info', arguments) },
    warn(this: Host) { return this._log('warn', arguments) },
    error(this: Host) { return this._log('error', arguments) },
    _log(this: Host, type: Level, args: ArrayLike<unknown>) {
        const list = toArr(args)
        if (list.length === 0) return this
        this.emit('all', type, clone(list))
        if (LoggerConstructor.level[type.toUpperCase()] < this._level) return this
        this.emit(type, clone(list))
        const print = type === 'debug' ? console.log : console[type]
        print.apply(console, this.formatter(type, list))
        return this
    },
}, { level: new Enum({ TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, SILENT: 5 }) })

type LoggerConstructor = Logger
export = LoggerConstructor
