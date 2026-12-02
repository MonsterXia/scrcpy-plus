// SPDX-License-Identifier: MIT
function capitalize(str: string): string {
    const first = str.charAt(0).toUpperCase()
    const rest = str.substring(1).toLowerCase()
    return first + rest
}

export = capitalize
