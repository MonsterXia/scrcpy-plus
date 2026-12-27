// SPDX-License-Identifier: MIT
function rtrim(str: string, chars?: string | string[]): string {
    if (chars == null) {
        const text = str as string & { trimRight?: () => string }
        if (text.trimRight) return text.trimRight()
        // The old right-side fallback recognizes less whitespace than trimRight.
        chars = ' \r\n\t\f\v'
    }

    let end = str.length - 1
    const charCount = chars.length
    scan: for (; end >= 0; end--) {
        const unit = str.charAt(end)
        for (let index = 0; index < charCount; index++) {
            if (chars[index] === unit) continue scan
        }
        break
    }
    return end >= 0 ? str.substring(0, end + 1) : ''
}

export = rtrim
