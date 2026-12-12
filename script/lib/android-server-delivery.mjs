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
const upstreamLicense = '5e6597827749877cca06765747bf29ed9205ed5021c6aec1ad42373711bcda05'
const attributionDigest = 'e600873f1f7a0db9ac2b587297e1a83d12c798be719fa653e4edba77e7792e18'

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
  assert.equal(licenseSha256, upstreamLicense, 'Unexpected scrcpy-server LICENSE')
  const attributionPath = path.join(workspace, 'vendor/scrcpy-server/ATTRIBUTION.txt')
  assert.ok(fs.lstatSync(attributionPath).isFile(), 'Expected regular scrcpy-server ATTRIBUTION.txt')
  const attribution = fs.readFileSync(attributionPath)
  const attributionSha256 = sha256(attribution)
  assert.equal(attributionSha256, attributionDigest, 'Unexpected scrcpy-server ATTRIBUTION.txt')
  const archive = path.join(resources, 'app.asar')
  assert.ok(fs.lstatSync(archive).isFile(), 'Expected regular app.asar')
  const name = 'THIRD_PARTY_NOTICES.txt'
  assert.ok(!asar.statFile(archive, name, false).unpacked, 'Expected notices inside app.asar')
  const notices = asar.extractFile(archive, name, false)
  const sections = notices.toString().split('\n\n' + '='.repeat(72) + '\n\n')
  for (const [file, content] of [['LICENSE', license], ['ATTRIBUTION.txt', attribution]]) {
    const heading = 'vendor/scrcpy-server/' + file
    const matches = sections.filter(part => part.split('\n', 1)[0].trim() === heading)
    const expected = heading + '\n\n' + content
    const error = 'Missing, duplicate or different scrcpy-server notice: ' + file
    assert.equal(matches.length, 1, error)
    // vendorNotices appends a single newline after the final section only.
    const [section] = matches
    assert.ok(section === expected || (section === sections.at(-1) && section === expected + '\n'), error)
  }
  return { android, source, sourceSha256: sha256(metadata), licenseSha256, attributionSha256, noticesSha256: sha256(notices) }
}

export function verifyRebuild(android, bytes) {
  const digest = sha256(bytes)
  assert.equal(digest, android.sha256, 'Android rebuild differs from the packaged scrcpy-server')
  return digest
}
