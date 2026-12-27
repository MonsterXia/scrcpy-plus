// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import cookie = require('./cookie')

export = function(key: string): void {
    const location = window.location
    const hosts = location.hostname.split('.')
    const segments = location.pathname.split('/')

    function tryRemove(options: cookie.IOptions = {}) {
        cookie.remove(key, options)
        return !cookie.get(key)
    }

    if (tryRemove()) return
    let domain = ''
    for (let i = hosts.length - 1; i >= 0; i--) {
        if (!hosts[i]) continue
        domain = domain ? hosts[i] + '.' + domain : hosts[i]
        let path = '/'
        if (tryRemove({ domain, path }) || tryRemove({ domain })) return
        for (const segment of segments) {
            if (!segment) continue
            path += segment
            if (tryRemove({ domain, path }) || tryRemove({ path })) return
            path += '/'
            if (tryRemove({ domain, path }) || tryRemove({ path })) return
        }
    }
}
