// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { harmonyMembers, verifyStagedHarmonyResources } from './lib/harmony-host-resources.mjs'
import { extractPinnedMembers } from './lib/pinned-zip.mjs'
import { deviceArchives } from './resources.mjs'
import video from '../vendor/native-video/manifest.json' with { type: 'json' }

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = 'xdevice_devicetest-26.0.0.500.dist-info/'
const digest = (data, format = 'hex') => createHash('sha256').update(data).digest(format)

// This pinned wheel uses plain, unquoted ASCII paths. Check only the selected
// files against the producer's RECORD. No path from RECORD is opened.
export function verifyWheelRecord(record, entries) {
  const rows = record.toString('utf8').trimEnd().split(/\r?\n/)
  for (const { file, bytes } of entries) {
    const matches = rows.filter(row => row.startsWith(file + ','))
    assert.deepEqual(matches, [`${file},sha256=${digest(bytes, 'base64url')},${bytes.length}`],
      'Missing, duplicate or inconsistent RECORD entry: ' + file)
  }
}

async function verifyWheel(archive, resources) {
  // All desktop targets ship the same ARM64 device payload.
  const [, agent] = deviceArchives('darwin', 'arm64')
  const groups = await harmonyMembers(root, 'darwin', 'arm64')
  const kit = groups[agent.directory]
  const libraries = groups['native-video']
  const license = 'xdevice-devicetest-LICENSE'
  assert.equal(kit[license], libraries[license], 'Wheel license differs between resource trees')
  assert.equal(agent.sourcePaths[license], dist + 'licenses/LICENSE')
  assert.equal(agent.sha256, video.wheel.sha256)
  const stat = await lstat(archive)
  assert.ok(stat.isFile() && stat.size === agent.size, 'Expected the original wheel of the pinned size')
  const wheel = await readFile(archive)
  assert.equal(digest(wheel), agent.sha256, 'Wheel SHA-256 mismatch')

  const wanted = new Map()
  for (const [name, file] of Object.entries(agent.sourcePaths)) {
    wanted.set(file, { file, size: agent.sizes[name], sha256: kit[name] })
  }
  for (const { file: name, size } of video.libraries) {
    const file = video.wheel.prefix + name
    wanted.set(file, { file, size, sha256: libraries[name] })
  }
  assert.equal(wanted.size, 8, 'Expected one agent, six video libraries and the wheel license')
  wanted.set(dist + 'METADATA', { file: dist + 'METADATA', size: 484,
    sha256: '117c394069e303559c8277c3207abc6b971f61bf4592eb32e0210f47710cd7ba' })
  wanted.set(dist + 'RECORD', { file: dist + 'RECORD', size: 7112,
    sha256: '1e551d2b18e9d061d35b1ba3173503cfbb43583f4e1dd4a3b2f28ad3279a0e0b' })
  const selected = extractPinnedMembers(wheel, wanted)
  const record = selected.find(entry => entry.file === dist + 'RECORD').bytes
  const entries = selected.filter(entry => entry.file !== dist + 'RECORD')
  verifyWheelRecord(record, entries)
  const metadata = entries.find(entry => entry.file === dist + 'METADATA').bytes.toString('utf8')
  assert.match(metadata, /^License-File: LICENSE$/m)
  assert.doesNotMatch(metadata, /^License(?:-Expression)?:/mi)

  // Use the very same digests and check both license copies, including the one
  // installed from the repository when the video SDK was imported offline.
  await verifyStagedHarmonyResources(resources, { [agent.directory]: kit, 'native-video': libraries })
  console.log(JSON.stringify({
    wheel: agent.sha256, record: digest(record), resources: path.resolve(resources),
    verified: entries.map(({ file, bytes }) => ({ file, size: bytes.length, sha256: digest(bytes) })),
    licenseFile: 'LICENSE', licenseExpression: null,
  }, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [archive, resources = path.join(root, 'resources'), ...extra] = process.argv.slice(2)
  assert.ok(archive && !extra.length, 'Usage: node script/verify-hypium-wheel.mjs <wheel> [resources]')
  await verifyWheel(archive, resources)
}
