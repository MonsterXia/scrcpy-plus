// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import clone = require('./clone')
import isArrLike = require('./isArrLike')
import random = require('./random')
import swap = require('./swap')
import values = require('./values')

function sample(obj: any, n: number): any[] {
    const pool = isArrLike(obj) ? clone(obj) : values(obj)
    const length = pool.length
    const count = Math.max(0, Math.min(n, length))

    // Move each selection into the prefix and draw the next from the rest.
    for (let selected = 0; selected < count; selected++) {
        swap(pool, selected, random(selected, length - 1))
    }
    return pool.slice(0, count)
}

export = sample
