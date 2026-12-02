// SPDX-License-Identifier: MIT
import splitCase = require('./splitCase')

function kebabCase(str: string): string {
    return splitCase(str).join('-')
}

export = kebabCase
