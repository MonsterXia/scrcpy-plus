// SPDX-License-Identifier: MIT
import isDate = require('./isDate')
import toInt = require('./toInt')

namespace timeAgo {
    export interface ITimeAgo {
        (date: Date | number, now?: Date | number): string
        i18n: string[][]
    }
}

const units = [60, 60, 24, 7, 365 / 7 / 12, 12]
function dateObject(value: Date | number): Date {
    return isDate(value) ? value as Date : new Date(value as number)
}

function formatDistance(date: Date | number, now?: Date | number): string {
    const origin = dateObject(date)
    const reference = dateObject(now || new Date())
    // Numeric subtraction observes Date's default conversion, not getTime.
    const seconds = ((reference as unknown as number) - (origin as unknown as number)) / 1000
    let distance = Math.abs(seconds)
    let column = 0
    for (const width of units) {
        if (!(distance >= width)) break
        distance /= width
        column += 2
    }
    const number = toInt(distance)
    const plural = number > (column === 0 ? 9 : 1)
    return timeAgo.i18n[column + (plural ? 1 : 0)][seconds > 0 ? 0 : 1].replace('%s', number as unknown as string)
}

const timeAgo = formatDistance as timeAgo.ITimeAgo
const phrases = [
    ['just now', 'right now'],
    ['%s seconds ago', 'in %s seconds'],
    ['1 minute ago', 'in 1 minute'],
    ['%s minutes ago', 'in %s minutes'],
    ['1 hour ago', 'in 1 hour'],
    ['%s hours ago', 'in %s hours'],
    ['1 day ago', 'in 1 day'],
    ['%s days ago', 'in %s days'],
    ['1 week ago', 'in 1 week'],
    ['%s weeks ago', 'in %s weeks'],
    ['1 month ago', 'in 1 month'],
    ['%s months ago', 'in %s months'],
    ['1 year ago', 'in 1 year'],
    ['%s years ago', 'in %s years'],
]
timeAgo.i18n = phrases
export = timeAgo
