// SPDX-License-Identifier: MIT
import isDate = require('./isDate')
import isStr = require('./isStr')
import lpad = require('./lpad')
import toStr = require('./toStr')

const tokens = /d{1,4}|m{1,4}|yy(?:yy)?|([HhMsTt])\1?|[LloSZWN]|"[^"]*"|'[^']*'/g
const timezone = /\b(?:[PMCEA][SDP]T|(?:Pacific|Mountain|Central|Eastern|Atlantic) (?:Standard|Daylight|Prevailing) Time|(?:GMT|UTC)(?:[-+]\d{4})?)\b/g
const pad = (value: number, digits = 2) => lpad(toStr(value), digits, '0')

type CalendarField = 'Date' | 'Day' | 'Month' | 'FullYear' | 'Hours' | 'Minutes' | 'Seconds' | 'Milliseconds'
type CalendarMethod = `get${'' | 'UTC'}${CalendarField}`

function dateFormat(date: Date, mask: string, utc?: boolean, gmt?: boolean): string
function dateFormat(mask: string, utc?: boolean, gmt?: boolean): string
function dateFormat(input: any, mask?: any, utc?: boolean, gmt?: boolean): string {
    if (arguments.length === 1 && isStr(input) && !/\d/.test(input)) {
        mask = input
        input = undefined
    }
    const value = input || new Date()
    const date: Date = isDate(value) ? value : new Date(value)
    let pattern = toStr(formatOptions.masks[mask] || mask || formatOptions.masks.default)
    const qualifier = pattern.slice(0, 4)
    if (qualifier === 'UTC:' || qualifier === 'GMT:') {
        utc = true
        if (qualifier === 'GMT:') gmt = true
        pattern = pattern.slice(4)
    }

    const prefix = utc ? 'getUTC' : 'get'
    const read = (field: CalendarField) => date[(prefix + field) as CalendarMethod]()
    const day = read('Date')
    const weekday = read('Day')
    const month = read('Month')
    const year = read('FullYear')
    const hour = read('Hours')
    const minute = read('Minutes')
    const second = read('Seconds')
    const millis = read('Milliseconds')
    const offset = utc ? 0 : date.getTimezoneOffset()
    const hour12 = () => hour % 12 || 12
    const morning = () => hour < 12

    // Render every field before replacement, including locale and timezone
    // lookups even if the selected pattern doesn't contain those tokens.
    const fields: Record<string, string | number> = {
        d: day, dd: pad(day), ddd: formatOptions.i18n.dayNames[weekday],
        dddd: formatOptions.i18n.dayNames[weekday + 7],
        m: month + 1, mm: pad(month + 1), mmm: formatOptions.i18n.monthNames[month],
        mmmm: formatOptions.i18n.monthNames[month + 12],
        yy: toStr(year).slice(2), yyyy: year,
        h: hour12(), hh: pad(hour12()), H: hour, HH: pad(hour),
        M: minute, MM: pad(minute), s: second, ss: pad(second),
        l: pad(millis, 3), L: pad(Math.round(millis / 10)),
        t: morning() ? 'a' : 'p', tt: morning() ? 'am' : 'pm',
        T: morning() ? 'A' : 'P', TT: morning() ? 'AM' : 'PM',
        Z: gmt ? 'GMT' : utc ? 'UTC' : (toStr(date).match(timezone) || ['']).pop()!.replace(/[^-+\dA-Z]/g, ''),
        o: (offset > 0 ? '-' : '+') + pad(Math.floor(Math.abs(offset) / 60) * 100 + Math.abs(offset) % 60, 4),
        S: ordinal(day),
    }
    // The callback returns raw fields for replace to coerce. Unimplemented
    // W/N become empty, while quoted tokens lose only the surrounding quotes.
    return pattern.replace(tokens, token => token in fields ? fields[token] as string : token.slice(1, -1))
}

function ordinal(day: number): string {
    // Keep each conversion separate, since date methods can be overridden.
    const suffixIndex = day % 10 > 3 ? 0 : +(day % 100 - day % 10 !== 10) * day % 10
    return ['th', 'st', 'nd', 'rd'][suffixIndex]
}

// These writable runtime properties belong to the exported function. They are
// not part of its historical declaration, and callers can replace whole tables.
const formatOptions = dateFormat as typeof dateFormat & {
    masks: Record<string, string>
    i18n: { dayNames: string[]; monthNames: string[] }
}
formatOptions.masks = {
    default: 'ddd mmm dd yyyy HH:MM:ss',
    shortDate: 'm/d/yy', mediumDate: 'mmm d, yyyy', longDate: 'mmmm d, yyyy', fullDate: 'dddd, mmmm d, yyyy',
    shortTime: 'h:MM TT', mediumTime: 'h:MM:ss TT', longTime: 'h:MM:ss TT Z',
    isoDate: 'yyyy-mm-dd', isoTime: 'HH:MM:ss',
    isoDateTime: "yyyy-mm-dd'T'HH:MM:sso", isoUtcDateTime: "UTC:yyyy-mm-dd'T'HH:MM:ss'Z'",
    expiresHeaderFormat: 'ddd, dd mmm yyyy HH:MM:ss Z',
}
formatOptions.i18n = {
    dayNames: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',
        'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    monthNames: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
        'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

export = dateFormat
