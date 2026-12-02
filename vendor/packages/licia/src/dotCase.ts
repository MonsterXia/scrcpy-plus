// SPDX-License-Identifier: MIT
import splitCase = require('./splitCase')

function dotCase(str: string): string {
    return splitCase(str).join('.')
}

export = dotCase
