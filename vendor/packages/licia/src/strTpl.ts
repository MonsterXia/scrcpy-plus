// SPDX-License-Identifier: MIT
import safeGet = require('./safeGet')
import toStr = require('./toStr')
import type types = require('./types')

const placeholder = /\{\{(.*?)\}\}/g

function strTpl(str: string, data: types.PlainObj<any>): string {
    function lookup(_token: string, path: string): string {
        return toStr(safeGet(data, path))
    }
    return str.replace(placeholder, lookup)
}

export = strTpl
