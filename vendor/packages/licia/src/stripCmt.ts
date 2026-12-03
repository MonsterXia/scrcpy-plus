// SPDX-License-Identifier: MIT
function stripCmt(str: string): string {
    const source = '__' + str + '__'
    let kept = ''
    let state: '' | '//' | '/*' | '/' | '"' | "'" = ''

    for (let index = 0; index < source.length; index++) {
        const unit = source.charAt(index)
        const next = source.charAt(index + 1)
        if (state === '//') {
            if (next === '\n') state = ''
            continue
        }
        if (state === '/*') {
            if (unit === '*' && next === '/') {
                state = ''
                index++
            }
            continue
        }
        if (state) {
            kept += unit
            // Only the immediately preceding backslash is considered, not parity.
            if (unit === state && source.charAt(index - 1) !== '\\') state = ''
            continue
        }
        if (unit === '/' && (next === '/' || next === '*')) {
            state = next === '/' ? '//' : '/*'
            continue
        }
        if (unit === '/' || unit === '"' || unit === "'") state = unit
        kept += unit
    }
    // The original post-trim even applies when an unterminated comment ate
    // the suffix padding. Do not replace this with a real JS lexer.
    return kept.slice(2, -2)
}

export = stripCmt
