// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import memStorage = require('./memStorage')

function canRoundTrip(storage: Storage | undefined): storage is Storage {
    try {
        const key = 'test-localStorage-' + Date.now()
        if (!storage) return false
        // Leave existing user data alone even when a timestamp collides.
        if (storage.getItem(key) !== null) return false
        storage.setItem(key, key)
        try { return storage.getItem(key) === key }
        finally { storage.removeItem(key) }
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
