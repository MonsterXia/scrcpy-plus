const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const load = () => import('../script/resources.mjs')

test('resource selection follows the existing HDC platform and architecture mapping', async () => {
  const { deviceArchives } = await load()
  for (const [platform, arch, name] of [
    ['win32', 'x64', 'win-x64'], ['darwin', 'arm64', 'mac-arm64'],
    ['darwin', 'x64', 'mac-x64'], ['linux', 'x64', 'mac-x64'],
  ]) {
    const [hdc, sdk] = deviceArchives(platform, arch)
    assert.equal(hdc.directory, 'hdc')
    assert.ok(hdc.url.endsWith('/hdc/hdc-' + name + '.zip'))
    assert.equal(sdk.directory, 'uitestkit_sdk')
    assert.ok(sdk.url.endsWith('/echo/uitestkit_sdk-1.1.0.zip'))
    for (const archive of [hdc, sdk]) {
      assert.match(archive.url, /\/[a-f0-9]{40}\//)
      assert.match(archive.sha256, /^[a-f0-9]{64}$/)
    }
  }
  assert.throws(() => deviceArchives('win32', 'arm64'), /No HDC archive/)
})

test('preparation verifies before installation and cleans up after failure or retry', async t => {
  const { prepareArchive } = await load()
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'device resources & '))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  // ZIP with one 0755 file, "fixture", containing "device resource\n".
  const zip = Buffer.from('UEsDBBQAAAAAAAAAIQCy6B36EAAAABAAAAAHAAAAZml4dHVyZWRldmljZSByZXNvdXJjZQpQSwECFAMUAAAAAAAAACEAsugd+hAAAAAQAAAABwAAAAAAAAAAAAAA7YEAAAAAZml4dHVyZVBLBQYAAAAAAQABADUAAAA1AAAAAAA=', 'base64')
  const oldNoProxy = process.env.no_proxy
  process.env.no_proxy = '127.0.0.1'
  t.after(() => {
    if (oldNoProxy === undefined) delete process.env.no_proxy
    else process.env.no_proxy = oldNoProxy
  })
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/missing' ? 404 : 200)
    res.end(req.url === '/invalid' ? 'invalid' : zip)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  const archive = { url, directory: 'hdc', sha256: createHash('sha256').update(zip).digest('hex') }
  const destination = path.join(root, 'hdc')
  const installed = path.join(destination, 'fixture')
  await fs.mkdir(destination)
  const caseInsensitive = await fs.stat(path.join(root, 'HDC')).then(() => true, () => false)
  await fs.writeFile(path.join(destination, caseInsensitive ? 'FIXTURE' : 'fixture'), 'earlier resource')
  await fs.writeFile(path.join(destination, 'other'), 'local file')
  await fs.writeFile(path.join(destination, caseInsensitive ? 'HDC.ZIP' : 'hdc.zip'), 'interrupted download')
  for (const overrides of [
    { url: url + '/missing' },
    { url: url + '/invalid' },
    { url: url + '/invalid', sha256: createHash('sha256').update('invalid').digest('hex') },
  ]) {
    await assert.rejects(prepareArchive(root, { ...archive, ...overrides }))
    assert.deepEqual(await fs.readdir(root), ['hdc'])
    assert.equal(await fs.readFile(installed, 'utf8'), 'earlier resource')
  }
  const rename = fs.rename
  const failure = Object.assign(new Error('locked output'), { code: 'EPERM' })
  const intercept = t.mock.method(fs, 'rename', (source, target) => {
    if (path.basename(source) === 'files' && target === destination) throw failure
    return rename(source, target)
  })
  await assert.rejects(prepareArchive(root, archive), error => error === failure)
  assert.equal(await fs.readFile(installed, 'utf8'), 'earlier resource')
  assert.equal(await fs.readFile(path.join(destination, 'other'), 'utf8'), 'local file')
  assert.deepEqual(await fs.readdir(root), ['hdc'])
  intercept.mock.restore()

  // Simulate interruption between moving the previous set and installing the new one.
  await fs.rename(destination, path.join(root, '.device-previous-hdc'))
  await fs.mkdir(path.join(root, '.device-staging-hdc'))
  await fs.writeFile(path.join(root, '.device-staging-hdc', 'download.zip'), 'interrupted')
  await assert.rejects(prepareArchive(root, { ...archive, url: url + '/missing' }))
  assert.equal(await fs.readFile(installed, 'utf8'), 'earlier resource')
  assert.deepEqual(await fs.readdir(root), ['hdc'])
  await Promise.all([prepareArchive(root, archive), prepareArchive(root, archive)])
  assert.deepEqual(await fs.readdir(root), ['hdc'])
  assert.deepEqual((await fs.readdir(destination)).sort(), ['fixture', 'other'])
  assert.equal(await fs.readFile(installed, 'utf8'), 'device resource\n')
  assert.equal(await fs.readFile(path.join(destination, 'other'), 'utf8'), 'local file')
  if (process.platform !== 'win32') assert.ok((await fs.stat(installed)).mode & 0o100)
})

test('Windows stages the rebuilt DLL and matching materials, Mac keeps the signed initialization pair', async t => {
  const { harmonyMembers, stageHarmonyResources, verifyStagedHarmonyResources } =
    await import('../script/lib/harmony-host-resources.mjs')
  const { hostUsbInputs, installHostUsb } = await import('../script/lib/host-libusb.mjs')
  const { deviceArchives } = await load()
  const workspace = path.resolve(__dirname, '..')
  const manifest = require('../vendor/harmony-host/members.json')
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rebuilt libusb '))
  t.after(() => fs.rm(tmp, { recursive: true, force: true }))
  const directory = path.join(tmp, 'hdc')
  await fs.mkdir(directory)
  const win = await harmonyMembers(workspace, 'win32', 'x64')
  await installHostUsb(directory, 'win-x64')
  const exe = Buffer.from('fixture HDC executable')
  await fs.writeFile(path.join(directory, 'hdc.exe'), exe)
  const files = { hdc: { ...win.hdc, 'hdc.exe': createHash('sha256').update(exe).digest('hex') } }
  const staged = path.join(tmp, 'staged')
  await fs.mkdir(staged)
  await stageHarmonyResources(tmp, staged, files)
  await verifyStagedHarmonyResources(staged, files)
  for (const input of await hostUsbInputs('win-x64')) {
    const output = path.join(staged, 'hdc', input.name)
    const original = await fs.readFile(output)
    await fs.appendFile(output, 'drift')
    await assert.rejects(verifyStagedHarmonyResources(staged, files), /checksum mismatch/)
    await fs.writeFile(output, original)
  }
  for (const arch of ['arm64', 'x64']) {
    const [archive] = deviceArchives('darwin', arch)
    const mac = await harmonyMembers(workspace, 'darwin', arch)
    assert.deepEqual(mac.hdc, manifest[archive.sha256])
    const [library] = await hostUsbInputs(archive.target)
    assert.notEqual(library.sha256, mac.hdc[library.name])
  }
})
