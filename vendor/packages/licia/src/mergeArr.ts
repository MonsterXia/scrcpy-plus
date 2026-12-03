// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import restArgs = require('./restArgs')

type MutableList = { length: number; [index: number]: unknown }

const mergeArr: <T, U>(first: ArrayLike<T>, ...arrays: ArrayLike<U>[]) => ArrayLike<T | U> =
    restArgs(function (destination: MutableList, sources: ArrayLike<unknown>[]) {
        let next = destination.length
        for (let source = 0; source < sources.length; source++) {
            const list = sources[source]
            for (let index = 0, end = list.length; index < end; index++) {
                destination[next++] = list[index]
            }
        }
        destination.length = next
        return destination
    })

export = mergeArr
