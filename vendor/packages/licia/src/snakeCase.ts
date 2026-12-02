// SPDX-License-Identifier: MIT
import splitCase = require('./splitCase')

function snakeCase(str: string): string {
    return splitCase(str).join('_')
}

export = snakeCase
