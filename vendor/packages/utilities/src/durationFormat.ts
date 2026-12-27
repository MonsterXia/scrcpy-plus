// SPDX-License-Identifier: MIT
/* module
 * since: 1.18.0
 */
import lpad = require('./lpad')
import toInt = require('./toInt')
import toStr = require('./toStr')

const floor = Math.floor
const tokens = /d{1,2}|h{1,2}|m{1,2}|s{1,2}|l{1,2}|"[^"]*"|'[^']*'/g
const zeroPad = (unit: number, size: number): string => lpad(toStr(unit), size, '0')

function durationFormat(duration: number, mask?: string): string
function durationFormat(duration: number, ...args: [mask?: string]): string {
    const [mask = 'hh:mm:ss'] = args
    const time = toInt(duration)
    const d = floor(time / 86400000)
    const h = floor(time / 3600000) % 24
    const m = floor(time / 60000) % 60
    const s = floor(time / 1000) % 60
    const l = floor(time) % 1000
    const fields: Record<string, string | number> = {
        d, h, hh: zeroPad(h, 2), m, mm: zeroPad(m, 2),
        s, ss: zeroPad(s, 2), l, ll: zeroPad(l, 3),
    }
    // Quoted spans lose their quotes; the historical unimplemented `dd` is empty.
    return mask.replace(tokens, token => token in fields ? fields[token] as string : token.slice(1, -1))
}

export = durationFormat
