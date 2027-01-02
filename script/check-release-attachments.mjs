import assert from 'node:assert/strict'
import { appendFile, lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { assertFileDigest, cliArchivePath } from './lib/cli-archive.mjs'
import { verifyMacRelease } from './lib/macos-release.mjs'
import { verifyWindowsRelease } from './lib/windows-release.mjs'

const target = process.argv[2]
assert.ok(target === 'win-x64' || target === 'mac-arm64', 'Expected win-x64 or mac-arm64')

const { productName, version } = JSON.parse(await readFile('package.json', 'utf8'))
const cli = cliArchivePath(version)
assert.ok(productName && !/[\r\n*?\\/\[\]{}!()]/.test(productName), 'Invalid release product name')
const windows = target === 'win-x64'
const installer = [productName, version, target].join('-') + (windows ? '.exe' : '.dmg')
const attachments = [
  installer,
  installer + '.blockmap',
  windows ? 'latest.yml' : 'latest-mac.yml',
  'verification-' + target + '.json',
  windows ? 'ios-sign-relink-x86_64-pc-windows-msvc.tar.gz' : 'ios-sign-relink-aarch64-apple-darwin.tar.gz',
]
if (!windows) {
  const archive = installer.replace(/\.dmg$/, '.zip')
  attachments.push(archive, archive + '.blockmap', 'verification-notary-mac-arm64.json', path.basename(cli))
}

for (const name of attachments) {
  const file = path.join('release', version, name)
  const info = await lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  assert.ok(info?.isFile() && info.size > 0, 'Missing or empty release attachment: ' + file)
}
if (windows) await verifyWindowsRelease(path.join('release', version, installer), version, process.env)
else {
  await assertFileDigest(cli, process.env.CLI_ARCHIVE_SHA256)
  await verifyMacRelease(path.join('release', version, installer), version, process.env)
}
if (process.env.GITHUB_OUTPUT) {
  // A one-digit glob range keeps the version directory in the upload archive.
  const [firstDigit] = version
  const pattern = 'release/[' + firstDigit + '-' + firstDigit + ']' + version.slice(1) + '/'
  const output = ['paths<<ATTACHMENTS', ...attachments.map(name => pattern + name), 'ATTACHMENTS', '']
  await appendFile(process.env.GITHUB_OUTPUT, output.join('\n'))
}
console.log('Verified release attachment set for ' + target)
