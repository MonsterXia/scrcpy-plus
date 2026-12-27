// SPDX-License-Identifier: MIT
import each = require('./each')

function values(obj: any): any[] {
    const collected: any[] = []
    each(obj, value => { collected.push(value) })
    return collected
}

export = values
