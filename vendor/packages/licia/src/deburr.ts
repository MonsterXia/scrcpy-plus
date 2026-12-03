// SPDX-License-Identifier: MIT
/* module
 * since: 1.6.1
 */
import has = require('./has')

// Latin-1 and Extended-A mappings adapted from Lodash deburr/_deburrLetter.
// Grouped by ASCII result; combining marks are handled in a separate pass.
const groups: Record<string, string> = {
    "A": "ÀÁÂÃÄÅĀĂĄ",
    "a": "àáâãäåāăą",
    "C": "ÇĆĈĊČ",
    "c": "çćĉċč",
    "D": "ÐĎĐ",
    "d": "ðďđ",
    "E": "ÈÉÊËĒĔĖĘĚ",
    "e": "èéêëēĕėęě",
    "I": "ÌÍÎÏĨĪĬĮİ",
    "i": "ìíîïĩīĭįı",
    "N": "ÑŃŅŇŊ",
    "n": "ñńņňŋ",
    "O": "ÒÓÔÕÖØŌŎŐ",
    "o": "òóôõöøōŏő",
    "U": "ÙÚÛÜŨŪŬŮŰŲ",
    "u": "ùúûüũūŭůűų",
    "Y": "ÝŶŸ",
    "y": "ýÿŷ",
    "Ae": "Æ",
    "ae": "æ",
    "Th": "Þ",
    "th": "þ",
    "ss": "ß",
    "G": "ĜĞĠĢ",
    "g": "ĝğġģ",
    "H": "ĤĦ",
    "h": "ĥħ",
    "J": "Ĵ",
    "j": "ĵ",
    "K": "Ķ",
    "k": "ķĸ",
    "L": "ĹĻĽĿŁ",
    "l": "ĺļľŀł",
    "R": "ŔŖŘ",
    "r": "ŕŗř",
    "S": "ŚŜŞŠ",
    "s": "śŝşšſ",
    "T": "ŢŤŦ",
    "t": "ţťŧ",
    "W": "Ŵ",
    "w": "ŵ",
    "Z": "ŹŻŽ",
    "z": "źżž",
    "IJ": "Ĳ",
    "ij": "ĳ",
    "Oe": "Œ",
    "oe": "œ",
    "'n": "ŉ",
}
const letters: Record<string, string> = {}
for (const replacement in groups) {
    if (!has(groups, replacement)) continue
    const group = groups[replacement]
    for (let index = 0; index < group.length; index++) letters[group.charAt(index)] = replacement
}

function deburr(str: string): string {
    // Do not normalize outside these two Latin blocks or remove newer marks.
    return str.replace(/[\xc0-\xd6\xd8-\xf6\xf8-\xff\u0100-\u017f]/g, unit => letters[unit])
        .replace(/[\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]/g, '')
}

export = deburr
