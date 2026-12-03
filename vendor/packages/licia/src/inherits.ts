// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import create = require('./create')
import type types = require('./types')

function inherits(Class: types.AnyFn, SuperClass: types.AnyFn): void {
    // This helper only replaces the prototype; it does not copy statics or
    // restore an own constructor property on the new prototype.
    Class.prototype = create(SuperClass.prototype)
}

export = inherits
