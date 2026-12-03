// SPDX-License-Identifier: MIT
import splitCase = require('./splitCase')

function spaceCase(str: string): string {
    return splitCase(str).join(' ')
}

export = spaceCase
