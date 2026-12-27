// SPDX-License-Identifier: MIT
/* module
 * env: node
 * callMode: legacy
 */
const lazyRequire = function exports<T>(requireFn: (moduleId: string) => T): (moduleId: string) => T {
    const cache: Record<string, T> = {}
    // Keep the published return type even though the runtime adds a thunk.
    return (function (name: string) {
        return function () {
            return cache[name] || (cache[name] = requireFn(name))
        }
    }) as unknown as (moduleId: string) => T
}

export = lazyRequire
