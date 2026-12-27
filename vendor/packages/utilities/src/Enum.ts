// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Class = require('./Class')
import each = require('./each')
import freeze = require('./freeze')
import isArr = require('./isArr')
import keys = require('./keys')

declare class Enum {
    size: number
    constructor(map: string[] | { [member: string]: any })
    [key: string]: any
}

const EnumConstructor = Class({
    initialize: function Enum(this: Enum, members: string[] | Record<string, any>) {
        if (isArr(members)) {
            this.size = members.length
            each(members, (member, index) => { this[member] = index })
        } else {
            this.size = keys(members).length
            each(members, (value, member) => { this[member] = value })
        }
        freeze(this)
    },
}) as unknown as typeof Enum

type EnumConstructor = Enum
export = EnumConstructor
