// SPDX-License-Identifier: MIT
function upperFirst(str: string): string {
    return str.length < 1 ? str : str[0].toUpperCase() + str.slice(1)
}

export = upperFirst
