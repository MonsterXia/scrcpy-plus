// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.19.0
 */

import invert = require('./invert')
import upperCase = require('./upperCase')

// copied from http://freenet.msp.mn.us/people/calguire/morse.html
const codes: Record<string, string> = {
    A: '.-',
    B: '-...',
    C: '-.-.',
    D: '-..',
    E: '.',
    F: '..-.',
    G: '--.',
    H: '....',
    I: '..',
    J: '.---',
    K: '-.-',
    L: '.-..',
    M: '--',
    N: '-.',
    O: '---',
    P: '.--.',
    Q: '--.-',
    R: '.-.',
    S: '...',
    T: '-',
    U: '..-',
    V: '...-',
    W: '.--',
    X: '-..-',
    Y: '-.--',
    Z: '--..',
    Á: '.--.-',
    Ä: '.-.-',
    É: '..-..',
    Ñ: '--.--',
    Ö: '---.',
    Ü: '..--',
    '1': '.----',
    '2': '..---',
    '3': '...--',
    '4': '....-',
    '5': '.....',
    '6': '-....',
    '7': '--...',
    '8': '---..',
    '9': '----.',
    '0': '-----',
    ',': '--..--',
    '.': '.-.-.-',
    '?': '..--..',
    ';': '-.-.-',
    ':': '---...',
    '/': '-..-.',
    '-': '-....-',
    "'": '.----.',
    '()': '-.--.-',
    _: '..--.-',
    '@': '.--.-.',
    ' ': '.......'
}

const symbols: Record<string, string> = invert(codes)

const morse = {
    encode(txt: string): string {
        const length = txt.length
        const tokens: string[] = new Array(length)
        for (let i = 0; i < length; i++) tokens[i] = codes[upperCase(txt[i])] || '?'
        return tokens.join(' ')
    },
    decode(morse: string): string {
        // Splitting only on literal ASCII space keeps empty and unknown tokens.
        const tokens = morse.split(' ')
        for (let i = 0, length = tokens.length; i < length; i++) tokens[i] = symbols[tokens[i]] || ' '
        return tokens.join('')
    },
}

export = morse
