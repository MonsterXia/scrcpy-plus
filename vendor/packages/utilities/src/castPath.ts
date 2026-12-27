// SPDX-License-Identifier: MIT
import has = require('./has')
import isArr = require('./isArr')

// Tokenize the existing syntax (original grammar adapted from Lodash
// _stringToPath): plain segments, bracketed numbers/quotes and empty fields.
const bracketNumber = '(-?\\d+(?:\\.\\d+)?)'
const doubleQuoted = '"((?:[^"\\\\]|\\\\.)*)"'
const singleQuoted = "'((?:[^'\\\\]|\\\\.)*)'"
const separator = '(?:[.]|\\[\\])'
const pathToken = new RegExp([
    `\\[(?:${bracketNumber}|${doubleQuoted}|${singleQuoted})\\]`,
    '[^.[\\]]+',
    `(?=${separator}(?:${separator}|$))`,
].join('|'), 'g')

function castPath(path: string | string[], obj?: any): string[] {
    if (isArr(path)) return path
    if (obj && has(obj, path)) return [path]

    const parts: string[] = []
    path.replace(pathToken, (token, numeric, double, single) => {
        const quoted = double === undefined ? single : double
        const unescaped = quoted === undefined ? numeric || token : quoted.replace(/\\(\\)?/g, '$1')
        parts.push(unescaped)
        return token
    })
    return parts
}

export = castPath
