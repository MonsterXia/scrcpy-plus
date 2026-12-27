// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import map = require('./map')
import max = require('./max')
import pluck = require('./pluck')

function unzip(arr: Array<any[]>): Array<any[]> {
    // Snapshot the widest row before asking pluck for any cell values.
    const width = max.apply(null, map(arr, row => row.length))
    const columns: Array<any[]> = Array(width)
    for (let column = 0; column < width; column++) {
        columns[column] = pluck(arr, column)
    }
    return columns
}

export = unzip
