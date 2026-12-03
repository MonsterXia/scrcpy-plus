// SPDX-License-Identifier: MIT
function ltrim(str: string, chars?: string | string[]): string {
    if (chars == null) {
        const text = str as string & { trimLeft?: () => string }
        return text.trimLeft ? text.trimLeft() : str.replace(/^\s+/, '')
    }

    const length = str.length
    const charCount = chars.length
    let start = 0
    // Match one UTF-16 unit at a time; an array entry need not be one unit.
    scan: for (; start < length; start++) {
        const unit = str.charAt(start)
        for (let index = 0; index < charCount; index++) {
            if (chars[index] === unit) continue scan
        }
        break
    }
    return start >= length ? '' : str.substr(start, length)
}

export = ltrim
