import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import yaml from 'js-yaml'
import { buildBlockMap } from 'app-builder-lib/out/targets/blockmap/blockmap.js'

const version = '1.0.5-dev.7'
const repository = 'MonsterXia/scrcpy-plus'
const config = JSON.parse(await readFile(process.argv[2]))
const root = path.resolve(config.root)
const source = JSON.parse(await readFile(path.join(root, 'build-source.json')))
assert.equal(source.sourceCommit, config.source)
assert.equal(source.runId, config.run)
const out = path.join(root, 'assets')
await mkdir(out)

async function digest(file, algorithm, encoding) {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest(encoding)
}
async function json(file) {
  return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
}
async function record(file, name = path.basename(file)) {
  const size = (await stat(file)).size
  assert.ok(size > 0)
  assert.match(name, /^[a-zA-Z0-9._-]+$/)
  return { name, size, sha256: await digest(file, 'sha256', 'hex') }
}

// Gzip encoding can differ across platforms. Compare all uncompressed bytes.
async function verifyMap(input) {
  const rebuilt = path.join(root, path.basename(input) + '.rebuilt.blockmap')
  await buildBlockMap(input, 'gzip', rebuilt)
  const [actual, expected] = await Promise.all([readFile(input + '.blockmap'), readFile(rebuilt)])
  assert.ok(gunzipSync(actual).equals(gunzipSync(expected)), 'Blockmap content mismatch: ' + input)
  console.log('Matching uncompressed blockmap', path.basename(input), actual.equals(expected) ? 'same gzip' : 'different gzip')
}
const files = []
const platformRecords = []
async function stage(file, name = path.basename(file)) {
  files.push(await record(file, name))
  await link(file, path.join(out, name))
}
for (const [arch, artifact, ext, yml, target] of [
  ['win-x64', 'windows-release-x64', '.exe', 'latest.yml', 'x86_64-pc-windows-msvc'],
  ['mac-arm64', 'macos-release-arm64', '.dmg', 'latest-mac.yml', 'aarch64-apple-darwin'],
]) {
  const dir = path.join(root, artifact, version)
  const original = 'Scrcpy Plus-' + version + '-' + arch + ext
  const publicName = original.replaceAll(' ', '-')
  const installer = path.join(dir, original)
  const installerReportName = 'verification-' + arch + '.json'
  const installerReportPath = path.join(dir, installerReportName)
  const installerReport = await json(installerReportPath)
  const sha256 = await digest(installer, 'sha256', 'hex')
  const sha512 = await digest(installer, 'sha512', 'base64')
  const size = (await stat(installer)).size
  assert.equal(installerReport.sourceCommit, config.source)
  assert.equal(installerReport.runUrl, source.runUrl)
  assert.equal(installerReport.installer, original)
  assert.equal(installerReport.sha256, sha256)
  assert.equal(installerReport.installationAndStartup, 'passed')
  const metadataPath = path.join(dir, yml)
  const metadata = yaml.load(await readFile(metadataPath, 'utf8'))
  assert.equal(metadata.version, version)
  const mac = ext === '.dmg'
  const entry = metadata.files.find(f => f.url === publicName)
  assert.equal(entry.size, size)
  assert.equal(entry.sha512, sha512)
  assert.equal(metadata.files.length, mac ? 2 : 1)
  if (mac) {
    const archive = original.replace(/\.dmg$/, '.zip')
    const zip = path.join(dir, archive)
    const zipSha512 = await digest(zip, 'sha512', 'base64')
    const zipEntry = metadata.files.find(f => f.url === archive.replaceAll(' ', '-'))
    assert.equal(zipEntry.size, (await stat(zip)).size)
    assert.equal(zipEntry.sha512, zipSha512)
    assert.equal(metadata.path, zipEntry.url)
    assert.equal(metadata.sha512, zipSha512)
    assert.deepEqual(installerReport.updateArchive, {
      file: archive, size: zipEntry.size, sha256: await digest(zip, 'sha256', 'hex'), sha512: zipSha512,
    })
    await verifyMap(zip)
    for (const suffix of ['', '.blockmap']) await stage(path.join(dir, archive + suffix), archive.replaceAll(' ', '-') + suffix)
  } else {
    assert.equal(metadata.path, publicName)
    assert.equal(metadata.sha512, sha512)
    assert.match(installerReport.nsis7zSha256, /^[0-9a-f]{64}$/)
  }
  const blockmap = installer + '.blockmap'
  await verifyMap(installer)
  const kitName = 'ios-sign-relink-' + target + '.tar.gz'
  const kit = path.join(dir, kitName)
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
  const kitJson = JSON.parse(execFileSync(tar, ['-xOzf', kit, './build-info.json'], {
    encoding: 'utf8', timeout: 90000, maxBuffer: 65536,
  }))
  assert.equal(kitJson.sourceCommit, config.source)
  assert.equal(kitJson.target, target)
  assert.equal(kitJson.installer, original)
  assert.equal(kitJson.installerSha256, sha256)
  for (const key of ['installedSignerSha256', 'buildSignerSha256', 'lockSha256', 'noticesSha256']) {
    assert.match(kitJson[key], /^[a-f0-9]{64}$/)
  }
  const details = { platform: arch, installer: publicName, sha256, sha512, size, ...(mac ? { updateArchive: installerReport.updateArchive } : {nsis7zSha256: installerReport.nsis7zSha256}), kit: kitName, kitBuildInfo: kitJson }
  if (ext === '.dmg') {
    for (const key of ['developerIdSignature', 'appNotarization', 'dmgNotarization', 'gatekeeper']) {
      assert.equal(installerReport[key], 'passed')
    }
    assert.equal(installerReport.version, version)
    assert.equal(installerReport.architecture, 'arm64')
    assert.deepEqual(installerReport.metadata, [yml])
    assert.equal(installerReport.sha512, sha512)
    assert.equal(installerReport.size, size)
    assert.match(installerReport.teamId, /^[A-Z0-9]{10}$/)
    const notary = path.join(dir, 'verification-notary-mac-arm64.json')
    const notaryReport = await json(notary)
    assert.equal(notaryReport.status, 'Accepted')
    details.notary = { status: notaryReport.status, id: notaryReport.id, teamId: installerReport.teamId }
    await stage(notary)
    const cli = path.join(dir, 'scrcpy-plus-cli-' + version + '.tgz')
    const pkg = JSON.parse(execFileSync('tar', ['-xOzf', cli, 'package/package.json']))
    assert.equal(pkg.version, version)
    assert.equal(pkg.name, 'scrcpy-plus-cli')
    await stage(cli)
  } else {
    assert.equal(installerReport.authenticodeStatus, 'NotSigned')
    assert.equal(kitJson.installedSignerSha256, kitJson.buildSignerSha256)
    details.authenticode = installerReport.authenticodeStatus
  }
  platformRecords.push(details)
  await stage(installer, publicName)
  await stage(blockmap, publicName + '.blockmap')
  await stage(metadataPath)
  await stage(installerReportPath)
  await stage(kit)
}
assert.equal(files.length, 14)
const common = {
  version, tag: 'v' + version, repository, sourceCommit: config.source,
  runId: source.runId, runUrl: source.runUrl, artifacts: source.artifacts,
  validatedAt: new Date().toISOString(), platforms: platformRecords,
}
const validationPath = path.join(out, 'release-validation.json')
await writeFile(validationPath, JSON.stringify({ ...common, files }, null, 2) + '\n', { flag: 'wx' })
files.push(await record(validationPath))
const checksumsPath = path.join(out, 'SHA256SUMS.txt')
await writeFile(checksumsPath, files.map(f => f.sha256 + '  ' + f.name).sort().join('\n') + '\n', { flag: 'wx' })
files.push(await record(checksumsPath))
assert.equal(new Set(files.map(f => f.name)).size, 16)
assert.equal((await readdir(out)).length, 16)
await writeFile(path.join(root, 'publication-manifest.json'), JSON.stringify({ ...common, files }, null, 2) + '\n', { flag: 'wx' })
console.log('Verified and staged 16 release assets for ' + config.source)
