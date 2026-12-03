// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */
import keys = require('./keys')

type Entries = Record<string, any>
const privateEntries: Entries = {}
const apiNames: Record<string, number> = {
    getItem: 1, setItem: 1, removeItem: 1, key: 1, clear: 1, length: 1,
}

function target(receiver: Entries, key: string): Entries {
    return apiNames[key] ? privateEntries : receiver
}

function visibleKeys(): string[] {
    return keys(methods).filter(name => !apiNames[name])
}

function storageKeys(): string[] {
    return visibleKeys().concat(keys(privateEntries))
}

function erase(receiver: Entries, names: string[]) {
    // An empty-string key historically stops this pass, not just that deletion.
    for (const name of names) {
        if (!name) break
        delete receiver[name]
    }
}

const methods = {
    getItem(this: Entries, key: string) {
        return target(this, key)[key] || null
    },
    setItem(this: Entries, key: string, value: string) {
        target(this, key)[key] = value
    },
    removeItem(this: Entries, key: string) {
        delete target(this, key)[key]
    },
    key(index: number) {
        const names = storageKeys()
        return index >= 0 && index < names.length ? names[index] : null
    },
    clear(this: Entries) {
        erase(this, visibleKeys())
        erase(privateEntries, keys(privateEntries))
    },
}

const memStorage = Object.defineProperty(methods, 'length', {
    configurable: true,
    enumerable: false,
    get() { return storageKeys().length },
}) as typeof window.localStorage
export = memStorage
