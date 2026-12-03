// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isDate = require('./isDate')
import isStr = require('./isStr')

const calendarDate = /^(\d{4})-?(\d{2})-?(\d{1,2})$/

function toDate(val: any): Date {
    if (!val) return new Date()
    if (isDate(val)) return val
    if (isStr(val)) {
        const parts = val.match(calendarDate)
        // Parse a calendar-only date in local time, including Date's overflow.
        if (parts) return new Date(parts[1] as unknown as number, +parts[2] - 1, parts[3] as unknown as number)
    }
    return new Date(val)
}

export = toDate
