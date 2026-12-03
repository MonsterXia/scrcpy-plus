// SPDX-License-Identifier: MIT
/* module
 * env: node
 * test: manual
 * since: 1.5.4
 */
import stackTrace = require('./stackTrace')
import each = require('./each')
import contain = require('./contain')

interface CachedModule {
    id: string
    filename: string
    children: CachedModule[]
}

declare const require: {
    (id: 'path'): { extname(path: string): string; dirname(path: string): string; resolve(...paths: string[]): string }
    resolve(id: string): string
    cache: Record<string, CachedModule | undefined>
}
declare const module: { filename: string; constructor: { _pathCache: Record<string, string> } }
const path = require('path')

function resolveFromCaller(id: string): string | undefined {
    if (id[0] === '.') {
        for (const frame of stackTrace()) {
            const filename = frame.getFileName()
            if (filename !== module.filename) {
                id = path.resolve(path.dirname(filename), id)
                break
            }
        }
    }
    try { return require.resolve(id) } catch { /* Not loaded/resolvable. */ }
}

const delRequireCache = function exports(id: string): void {
    const filename = resolveFromCaller(id)
    if (!filename) return
    const root = require.cache[filename]
    if (!root) return

    const visited: Record<string, boolean> = {}
    function evict(current: CachedModule): void {
        visited[current.id] = true
        each(current.children, child => {
            const { filename, id } = child
            if (path.extname(filename) !== '.node' && !visited[id]) evict(child)
        })
        delete require.cache[current.id]
    }
    evict(root)

    each(module.constructor._pathCache, (_, key) => {
        if (contain(key, filename)) delete module.constructor._pathCache[key]
    })
}

export = delRequireCache
