// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import each = require('./each')
import type types = require('./types')

function createAssigner(keysFn: types.AnyFn, defaults: boolean): types.AnyFn {
    return function (destination: any) {
        for (let index = 1, end = arguments.length; index < end; index++) {
            const source = arguments[index]
            each(keysFn(source), (key: any) => {
                if (defaults && destination[key] !== undefined) return
                destination[key] = source[key]
            })
        }
        return destination
    }
}

export = createAssigner
