// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import random = require('./random')

function randomItem(arr: any[]): any {
    const index = random(0, arr.length - 1)
    return arr[index]
}

export = randomItem
