// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import sample = require('./sample')

function shuffle(arr: any[]): any[] {
    return sample(arr, Infinity)
}

export = shuffle
