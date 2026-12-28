// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buildBlockMap } from 'app-builder-lib/out/targets/blockmap/blockmap.js'

export async function verifyUpdateArtifact(file) {
  const sha256 = createHash('sha256')
  const sha512 = createHash('sha512')
  let size = 0
  for await (const bytes of createReadStream(file)) {
    sha256.update(bytes)
    sha512.update(bytes)
    size += bytes.length
  }
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'plus-blockmap-check-'))
  try {
    const expected = path.join(temporary, 'expected.blockmap')
    await buildBlockMap(file, 'gzip', expected)
    assert.ok((await readFile(`${file}.blockmap`)).equals(await readFile(expected)), `Stale or corrupt blockmap for ${path.basename(file)}`)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
  return { sha256: sha256.digest('hex'), sha512: sha512.digest('base64'), size }
}
