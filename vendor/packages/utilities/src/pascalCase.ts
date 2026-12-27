// SPDX-License-Identifier: MIT
import camelCase = require('./camelCase')
import upperFirst = require('./upperFirst')

function pascalCase(str: string): string {
    // Use camelCase's ASCII word matching for subsequent parts, but uppercase
    // the first UTF-16 unit of the result (which may be outside ASCII).
    return upperFirst(camelCase(str))
}

export = pascalCase
