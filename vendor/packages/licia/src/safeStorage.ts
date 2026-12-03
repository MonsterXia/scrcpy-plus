// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import memStorage = require('./memStorage')

function canRoundTrip(storage: Storage | undefined): storage is Storage {
    try {
        const key = 'test-localStorage-' + Date.now()
        storage!.setItem(key, key)
        const found = storage!.getItem(key)
        storage!.removeItem(key)
        return found === key
    } catch {
        // Merely having a Storage object is not proof that it is writable.
        return false
    }
}

export = function(type?: string): typeof window.localStorage {
    let native: Storage | undefined
    // Keep getters outside the probe: a throwing window accessor still propagates.
    const backend = type || 'local'
    if (backend === 'local') native = window.localStorage
    else if (backend === 'session') native = window.sessionStorage
    return canRoundTrip(native) ? native : memStorage
}
