// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifestPath = 'vendor/manifest.json'
const { values } = parseArgs({ options: { ref: { type: 'string' }, json: { type: 'boolean' } } })
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })

try {
  const ref = values.ref && git('rev-parse', '--verify', '--end-of-options', `${values.ref}^{commit}`).trim()
  const manifest = JSON.parse(ref ? git('show', `${ref}:${manifestPath}`) : fs.readFileSync(path.join(root, manifestPath), 'utf8'))
  const importedFiles = manifest.packages.find(packageEntry => packageEntry.name === 'licia')?.importedFiles
  if (!importedFiles) throw new Error('Missing Licia source manifest')
  const expected = Object.keys(importedFiles).map(file => /^src\/([^/]+)\.js$/.exec(file)?.[1]).filter(Boolean).sort()
  // Older commits still contain the original source directory.
  const sourceDir = ref && !git('ls-tree', '--name-only', ref, 'vendor/packages/utilities').trim()
    ? 'vendor/packages/licia/src' : 'vendor/packages/utilities/src'
  const files = ref ? git('ls-tree', '-z', '--name-only', `${ref}:${sourceDir}`).split('\0')
    : fs.readdirSync(path.join(root, sourceDir), { withFileTypes: true }).filter(file => file.isFile()).map(file => file.name)
  const modes = new Map()
  const originalNames = new Set(expected)
  if (!expected.length) throw new Error('Licia manifest contains no source modules')
  for (const file of files) {
    const match = /^([^/]+)\.(js|ts)$/.exec(file)
    if (!match || file.endsWith('.d.ts')) continue
    const [, name, extension] = match
    if (!originalNames.has(name)) throw new Error(`Unaccounted Licia source: ${file}`)
    if (modes.has(name)) throw new Error(`Duplicate Licia source: ${name}`)
    modes.set(name, extension)
  }
  const missing = expected.filter(name => !modes.has(name))
  if (missing.length) throw new Error(`Missing Licia source modules: ${missing.join(', ')}`)
  const rewritten = expected.filter(name => modes.get(name) === 'ts')
  const remaining = expected.filter(name => modes.get(name) === 'js')
  const status = { ref: ref || 'working-tree', total: expected.length, rewritten, remaining }
  if (values.json) console.log(JSON.stringify(status, null, 2))
  else {
    console.log(`${status.ref}: ${rewritten.length}/${status.total} TypeScript inputs, ${remaining.length} legacy JavaScript inputs`)
    if (remaining.length) console.log(remaining.join(' '))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
