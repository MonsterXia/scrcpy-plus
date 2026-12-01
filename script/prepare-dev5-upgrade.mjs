// SPDX-License-Identifier: MIT
// Used only by the manual CI upgrade check on disposable hosted runners.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { appendFile, mkdtemp, readFile } from 'node:fs/promises'
import path from 'node:path'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const windows = process.platform === 'win32' && process.arch === 'x64'
assert.ok(windows || (process.platform === 'darwin' && process.arch === 'arm64'))
const { manifest } = JSON.parse(await readFile(new URL('../docs/releases/1.0.5-dev.5-evidence.json', import.meta.url)))
const name = 'Scrcpy-Plus-1.0.5-dev.5-' + (windows ? 'win-x64.exe' : 'mac-arm64.dmg')
const expected = manifest.files.find(file => file.name === name)
const directory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'dev5-upgrade-'))
const installer = path.join(directory, name)
execFileSync('curl', ['--fail', '--location', '--retry', '3', '--output', installer,
  'https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5-dev.5/' + name], { stdio: 'inherit' })
const hash = createHash('sha256')
for await (const chunk of createReadStream(installer)) hash.update(chunk)
assert.equal(hash.digest('hex'), expected.sha256)
await appendFile(process.env.GITHUB_ENV, `SCRCPY_PLUS_UPGRADE_BASELINE=${installer}\n`)
