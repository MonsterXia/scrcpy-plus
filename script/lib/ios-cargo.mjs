// SPDX-License-Identifier: MIT
import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const host = `${process.platform}-${process.arch}`
export const iosCargoTarget = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc',
}[host]

// Cargo reports the actual output even on a fresh cache hit or when a caller
// overrides target-dir. Cargo sets executable to null for a cdylib.
export function buildIosCargoArtifact({ manifest, name, kind, filename, env = process.env }) {
  if (!iosCargoTarget) throw new Error(`Unsupported iOS build host: ${host}`)
  const binary = kind === 'bin'
  const result = spawnSync('cargo', [
    'build', '--locked', '--release', ...(binary ? ['--bin', name] : ['--lib']),
    '--target', iosCargoTarget, '--manifest-path', manifest, '--message-format=json-render-diagnostics',
  ], {
    cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
    // The signer emits a compiler-artifact record for hundreds of dependencies.
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`cargo failed to build ${name}`)

  const expected = path.join(root, manifest)
  const matches = []
  let finished = false
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line) continue
    const message = JSON.parse(line)
    if (message.reason === 'build-finished') {
      if (finished || message.success !== true) throw new Error(`Invalid Cargo result for ${filename}`)
      finished = true
    }
    if (message.reason !== 'compiler-artifact' || message.target.name !== name ||
        !path.isAbsolute(message.manifest_path) || path.relative(expected, message.manifest_path)) continue
    if (finished) throw new Error(`Late Cargo artifact for ${filename}`)
    matches.push(message)
  }
  if (!finished || matches.length !== 1) throw new Error(`Expected one Cargo artifact for ${filename}`)
  const { target, filenames, executable, profile } = matches[0]
  const files = Array.isArray(filenames) ? filenames.filter(file => path.basename(file) === filename) : []
  const isKind = values => Array.isArray(values) && values.length === 1 && values[0] === kind
  if (!isKind(target.kind) || !isKind(target.crate_types) || profile?.test ||
      files.length !== 1 || !path.isAbsolute(files[0]) ||
      (binary ? executable !== files[0] : executable !== null)) {
    throw new Error(`Invalid Cargo artifact for ${filename}`)
  }
  const stat = lstatSync(files[0])
  if (!stat.isFile() || !stat.size) {
    throw new Error(`Invalid ${binary ? 'iOS signer' : 'USB stream library'}: ${files[0]}`)
  }
  return files[0]
}
