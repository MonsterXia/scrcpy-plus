// SPDX-License-Identifier: MIT
function isJson(val: string): boolean {
    try {
        void JSON.parse(val)
    } catch {
        return false
    }
    return true
}

export = isJson
