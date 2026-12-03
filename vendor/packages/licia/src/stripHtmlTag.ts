// SPDX-License-Identifier: MIT
const tagLike = /<[^>]*>/g

function stripHtmlTag(str: string): string {
    // A textual filter, not an HTML parser or sanitizer.
    return str.replace(tagLike, '')
}

export = stripHtmlTag
