import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import asar from '@electron/asar'
import { validatePlatformBackends } from '../platform-backend-resources.mjs'

// Independent of the package manifest and of the working copy's SOURCE.json.
const upstream = {
  repository: 'https://github.com/Genymobile/scrcpy',
  commit: 'e5e58b1b307d92cbe3432431a9e22cd648f8d4d1',
  version: '3.3.3',
}
const vendorLicense = '01c12035bf35af37241298dc7ad538eb2a07e5c940437bc6876feeaa9d1951d0'

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export async function inspectAndroidServer(resources, workspace = process.cwd()) {
  const { android } = await validatePlatformBackends(resources, workspace)
  const installed = file => fs.readFileSync(path.join(resources, 'android', file))
  const metadata = installed('SOURCE.json')
  const source = JSON.parse(metadata)
  assert.deepEqual(source, upstream, 'Unexpected scrcpy-server SOURCE.json')
  assert.equal(android.sourceCommit, source.commit, 'Unexpected Android sourceCommit')
  const license = installed('LICENSE')
  const licenseSha256 = sha256(license)
  assert.equal(licenseSha256, vendorLicense, 'Unexpected scrcpy-server LICENSE')
  const archive = path.join(resources, 'app.asar')
  assert.ok(fs.lstatSync(archive).isFile(), 'Expected regular app.asar')
  const name = 'THIRD_PARTY_NOTICES.txt'
  assert.ok(!asar.statFile(archive, name, false).unpacked, 'Expected notices inside app.asar')
  const notices = asar.extractFile(archive, name, false)
  const heading = 'vendor/scrcpy-server/LICENSE\n\n'
  const sections = notices.toString().split('\n\n' + '='.repeat(72) + '\n\n')
    .filter(part => part.startsWith(heading))
  const expected = heading + license
  assert.ok(sections.length === 1 && (sections[0] === expected || sections[0] === expected + '\n'),
    'Missing, duplicate or different scrcpy-server notice')
  return { android, source, sourceSha256: sha256(metadata), licenseSha256, noticesSha256: sha256(notices) }
}

export function verifyRebuild(android, bytes) {
  const digest = sha256(bytes)
  assert.equal(digest, android.sha256, 'Android rebuild differs from the packaged scrcpy-server')
  return digest
}
