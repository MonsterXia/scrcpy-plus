// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.24.0
 * callMode: legacy
 */

import cloneDeep = require('./cloneDeep')
import defaults = require('./defaults')
import each = require('./each')
import every = require('./every')
import filter = require('./filter')
import map = require('./map')
import repeat = require('./repeat')
import rtrim = require('./rtrim')
import strWidth = require('./strWidth')
import trim = require('./trim')

const defaultBorder = {
    topBody: '─', topJoin: '┬', topLeft: '┌', topRight: '┐',
    bottomBody: '─', bottomJoin: '┴', bottomLeft: '└', bottomRight: '┘',
    bodyLeft: '│', bodyRight: '│', bodyJoin: '│',
    joinBody: '─', joinLeft: '├', joinRight: '┤', joinJoin: '┼',
}

type Border = typeof defaultBorder
type Horizontal = 'top' | 'join' | 'bottom'
interface Column {
    width: number
    paddingLeft: number
    paddingRight: number
}
type RuntimeOptions = table.IOptions & { columns?: Column[] }

function table(rows: string[][], options?: table.IOptions): string
function table(rows: string[][]): string {
    const supplied: RuntimeOptions | undefined = arguments[1]
    const options = supplied === undefined ? {} : supplied
    const data = cloneDeep(rows)
    applyBorderDefaults(options)
    options.columns = measureColumns(data)
    const columns = options.columns
    const columnCount = columns.length

    for (const row of data) {
        while (row.length < columnCount) row.push('')
    }
    for (const row of data) {
        for (let index = 0, length = row.length; index < length; index++) {
            const column = columns[index]
            const value = row[index]
            const padding = column.width - strWidth(value) - column.paddingRight
            const padded = repeat(' ', column.paddingLeft) + value + repeat(' ', padding)
            if (padded) row[index] = padded
        }
    }

    let output = horizontal('top', options.border as Border, columns) + '\n'
    each(data, (row, index) => {
        const border = options.border as Border
        output += border.bodyLeft + row.join(border.bodyJoin) + border.bodyRight + '\n'
        output += index === data.length - 1 ? horizontal('bottom', border, columns) : horizontal('join', border, columns) + '\n'
    })
    return output
}

namespace table {
    export interface IOptions {
        border?: {
            topBody?: string
            topJoin?: string
            topLeft?: string
            topRight?: string
            bottomBody?: string
            bottomJoin?: string
            bottomLeft?: string
            bottomRight?: string
            bodyLeft?: string
            bodyRight?: string
            bodyJoin?: string
            joinBody?: string
            joinLeft?: string
            joinRight?: string
            joinJoin?: string
        }
    }

    export function parse(table: string, options?: IOptions): string[][]
    export function parse(table: string): string[][] {
        const supplied: IOptions | undefined = arguments[1]
        const options = supplied === undefined ? {} : supplied
        applyBorderDefaults(options)
        const border = options.border as Border
        let borderCharacters = ' '
        each(border, char => { borderCharacters += char })

        const lines = filter(table.split('\n'), line => trim(trim(line), borderCharacters) !== '')
        let width = 0
        for (const line of lines) width = Math.max(width, strWidth(line))
        const padded = map(lines, line => line + repeat(' ', width - strWidth(line)))
        const first = padded[0]
        const left = border.bodyLeft ? first.indexOf(border.bodyLeft) : -1
        const right = border.bodyRight ? first.lastIndexOf(border.bodyRight) : -1
        const body = left < 0 ? padded : map(padded, line => line.slice(left + 1, right < 0 ? undefined : right))
        return readColumns(body, border.bodyJoin)
    }
}

function applyBorderDefaults(options: table.IOptions): void {
    options.border = options.border || {}
    defaults(options.border, defaultBorder)
}

function measureColumns(rows: string[][]): Column[] {
    const columns: Column[] = []
    for (const row of rows) {
        for (let index = 0, length = row.length; index < length; index++) {
            const column = columns[index] || (columns[index] = { width: 2, paddingLeft: 1, paddingRight: 1 })
            const width = strWidth(row[index]) + 2
            if (width > column.width) column.width = width
        }
    }
    return columns
}

function horizontal(edge: Horizontal, border: Border, columns: Column[]): string {
    const left = border[`${edge}Left`]
    const right = border[`${edge}Right`]
    const fill = border[`${edge}Body`]
    const join = border[`${edge}Join`]
    return left + map(columns, column => repeat(fill, column.width)).join(join) + right
}

function readColumns(lines: string[], join: string): string[][] {
    const length = lines[0].length
    const rows: string[][] = []
    let start = 0
    for (let index = 0; index < length; index++) {
        const separator = every(lines, line => (line[index] || '') === join)
        if (!separator && index !== length - 1) continue

        // Display widths and UTF-16 offsets can differ. The original scanner
        // includes the string "undefined" when this column extends past a line.
        const fields = map(lines, line => {
            let value = line.slice(start, index + 1)
            for (let missing = Math.max(start, line.length); missing <= index; missing++) {
                value += 'undefined'
            }
            return value
        })
        const empty = filter(fields, field => rtrim(field, ' ' + join) === '').length
        for (let row = 0; row < lines.length; row++) {
            const field = trim(separator ? fields[row].slice(0, -1) : fields[row])
            const cells = rows[row] || (rows[row] = [])
            if (empty < lines.length - 1) cells.push(field)
            else if (cells.length && field) cells[cells.length - 1] += join + field
        }
        start = index + 1
    }
    return rows
}

export = table
