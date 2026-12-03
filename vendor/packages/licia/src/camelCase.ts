// SPDX-License-Identifier: MIT
import splitCase = require('./splitCase')

function camelCase(str: string): string {
    const [first, ...parts] = splitCase(str)
    return first + parts.map(part => part.replace(/\w/, letter => letter.toUpperCase())).join('')
}

export = camelCase
