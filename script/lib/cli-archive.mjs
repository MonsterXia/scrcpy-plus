import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

export function cliArchivePath(version) {
  assert.match(version, /^[0-9][a-zA-Z0-9.+-]*$/, 'Invalid release version')
  return path.join('release', version, 'scrcpy-plus-cli-' + version + '.tgz')
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export async function assertFileDigest(file, expected) {
  assert.match(expected ?? '', /^[a-f0-9]{64}$/, 'Missing or invalid SHA-256 for ' + file)
  assert.ok((await lstat(file)).isFile(), 'Expected a regular file: ' + file)
  assert.equal(sha256(await readFile(file)), expected, 'SHA-256 mismatch for ' + file)
}
