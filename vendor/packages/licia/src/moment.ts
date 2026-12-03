// SPDX-License-Identifier: MIT
/* module
 * env: all
 * test: manual
 * callMode: legacy
 */

import Class = require('./Class')
import dateFormat = require('./dateFormat')
import extend = require('./extend')
import isLeapYear = require('./isLeapYear')
import isNil = require('./isNil')
import map = require('./map')
import ms = require('./ms')
import toDate = require('./toDate')
import toStr = require('./toStr')

declare namespace moment {
    class M {
        constructor(value: string | Date)
        format(mask: string): string
        isValid(): boolean
        isLeapYear(): boolean
        isSame(that: M): boolean
        valueOf(): number
        isBefore(that: M): boolean
        isAfter(that: M): boolean
        year(): number
        year(number: any): M
        month(): number
        month(number: any): M
        date(): number
        date(number: any): M
        hour(): number
        hour(number: any): M
        minute(): number
        minute(number: any): M
        second(): number
        second(number: any): M
        millisecond(): number
        millisecond(number: any): M
        unix(): number
        clone(): M
        toDate(): Date
        toArray(): number[]
        toJSON(): string
        toISOString(): string
        toObject(): any
        toString(): string
        set(unit: string, num: number): M
        startOf(unit: string): M
        endOf(unit: string): M
        daysInMonth(): number
        add(num: number, unit: string): M
        subtract(num: number, unit: string): M
        diff(input: M | string | Date, unit: string, asFloat: boolean): number
    }
}

type Field = 'year' | 'month' | 'date' | 'hour' | 'minute' | 'second' | 'millisecond'
type Host = moment.M & Record<`_${Field}`, number> & {
    _d: Date
    _init(): Host
}

const aliases: Record<string, string> = {
    y: 'year', M: 'month', D: 'date', d: 'day', h: 'hour', m: 'minute', s: 'second', ms: 'millisecond',
}
const fields: Array<[Field, number]> = [
    ['year', 0], ['month', 0], ['date', 1], ['hour', 0], ['minute', 0], ['second', 0], ['millisecond', 0],
]
const setters = {
    year: 'setFullYear', month: 'setMonth', date: 'setDate', hour: 'setHours',
    minute: 'setMinutes', second: 'setSeconds', millisecond: 'setMilliseconds',
} as const
const suffixes: Record<string, string> = { day: 'd', hour: 'h', minute: 'm', second: 's', millisecond: '' }
const milliseconds: Record<string, number> = { day: 86400000, hour: 3600000, minute: 60000, second: 1000 }

function unitName(unit: string): string {
    const name = toStr(unit)
    return aliases[name] || name.toLowerCase().replace(/s$/, '')
}

function accessor(field: Field) {
    return function(this: Host, value?: number): number | moment.M {
        return isNil(value) ? this[`_${field}`] : this.set(field, value!)
    }
}

function shift(direction: number) {
    return function(this: Host, amount: number, unit: string): moment.M {
        const name = unitName(unit)
        if (name === 'month') return this.month(this._month + direction * amount)
        if (name === 'year') return this.year(this._year + direction * amount)
        this._d = new Date(this.valueOf() + direction * ms(amount + suffixes[name]))
        return this._init()
    }
}

function isField(unit: string): unit is Field {
    return Object.prototype.hasOwnProperty.call(setters, unit)
}

function monthsBetween(from: moment.M, to: moment.M): number {
    const months = (to.year() - from.year()) * 12 + (to.month() - from.month())
    const atMonth = from.clone().add(months, 'months')
    const delta = +to - +atMonth
    // The adjacent calendar anchor determines the length of the fractional month.
    const direction = delta < 0 ? -1 : 1
    const adjacent = from.clone().add(months + direction, 'months')
    const fraction = delta / (direction * (+adjacent - +atMonth))
    return -(months + fraction) || 0
}

const Moment = Class({
    initialize: function Moment(this: Host, input: unknown) {
        this._d = toDate(input)
        this._init()
    },
    _init(this: Host) {
        const date = this._d
        extend(this, {
            _year: date.getFullYear(),
            _month: date.getMonth(),
            _date: date.getDate(),
            _hour: date.getHours(),
            _minute: date.getMinutes(),
            _second: date.getSeconds(),
            _millisecond: date.getMilliseconds(),
        })
        return this
    },
    format(this: Host, mask: string) { return dateFormat(this._d, mask) },
    isValid(this: Host) { return this._d.toString() !== 'Invalid Date' },
    isLeapYear(this: Host) { return isLeapYear(this._year) },
    isSame(this: Host, that: moment.M) { return this.valueOf() === that.valueOf() },
    valueOf(this: Host) { return this._d.getTime() },
    isBefore(this: Host, that: moment.M) { return this.valueOf() < that.valueOf() },
    isAfter(this: Host, that: moment.M) { return this.valueOf() > that.valueOf() },
    year: accessor('year'),
    month: accessor('month'),
    date: accessor('date'),
    hour: accessor('hour'),
    minute: accessor('minute'),
    second: accessor('second'),
    millisecond: accessor('millisecond'),
    unix(this: Host) { return Math.floor(this.valueOf() / 1000) },
    clone(this: Host) { return new Moment(this) },
    toDate(this: Host) { return new Date(this._d as unknown as number) },
    toArray(this: Host) { return map(fields, ([field]) => this[`_${field}`]) },
    toJSON(this: Host) { return this.toISOString() },
    toISOString(this: Host) { return this.toDate().toISOString() },
    toObject(this: Host) {
        return {
            years: this._year, months: this._month, date: this._date, hours: this._hour,
            minutes: this._minute, seconds: this._second, milliseconds: this._millisecond,
        }
    },
    toString(this: Host) { return this._d.toUTCString() },
    set(this: Host, unit: string, value: number) {
        const date = this._d
        const name = unitName(unit)
        if (isField(name)) date[setters[name]](value)
        return this._init()
    },
    startOf(this: Host, unit: string) {
        const name = unitName(unit)
        const boundary = name === 'day' ? 'date' : name
        let resetting = false
        for (const [field, initial] of fields) {
            if (resetting) this[field](initial)
            if (field === boundary) resetting = true
        }
        return this
    },
    endOf(this: Host, unit: string) {
        return this.startOf(unit).add(1, unit).subtract(1, 'ms')
    },
    daysInMonth(this: Host) { return this.clone().endOf('month').date() },
    add: shift(1),
    subtract: shift(-1),
    diff(this: Host, input: unknown, unit: string, asFloat: boolean) {
        const other = input instanceof Moment ? input : new Moment(input)
        const name = unitName(unit)
        const elapsed = +this - +other
        let result = elapsed
        if (name === 'month' || name === 'year') result = monthsBetween(this, other) / (name === 'year' ? 12 : 1)
        else if (Object.prototype.hasOwnProperty.call(milliseconds, name)) result = elapsed / milliseconds[name]
        if (asFloat) return result
        return result < 0 ? Math.ceil(result) || 0 : Math.floor(result)
    },
}) as unknown as new(input: unknown) => Host

function moment(value: string | Date): moment.M {
    return new Moment(value)
}

export = moment
