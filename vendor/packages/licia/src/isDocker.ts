// SPDX-License-Identifier: MIT
/* module
 * env: node
 * since: 1.35.0
 */
import contain = require('./contain')
import memoize = require('./memoize')

declare function require(name: 'fs'): { statSync(path: string): unknown; readFileSync(path: string, encoding: 'utf8'): string }
const fs = require('fs')

function mentionsDocker(file: string): boolean {
    let text: string
    try { text = fs.readFileSync(file, 'utf8') } catch { return false }
    try { return contain(text, 'docker') } catch { return false }
}

const detect = memoize(function (): boolean {
    try { fs.statSync('/.dockerenv'); return true } catch { /* No readable marker. */ }
    const candidates = ['/proc/self/cgroup', '/proc/self/mountinfo']
    for (const file of candidates) if (mentionsDocker(file)) return true
    return false
})
// Preserve memoize's live cache without publishing an extra declaration.
const isDocker: () => boolean = detect as () => boolean
export = isDocker
