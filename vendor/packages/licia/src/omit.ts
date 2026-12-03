// SPDX-License-Identifier: MIT
import pick = require('./pick')

type Selector = string | string[] | Function
function omit(obj: any, filter: Selector): any {
    // The third argument is an internal convention, not a public overload.
    return (pick as (object: any, selector: Selector, invert: boolean) => any)(obj, filter, true)
}

export = omit
