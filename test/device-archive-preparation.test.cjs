const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { pathToFileURL } = require('node:url')
const { crc32, deflateRawSync } = require('node:zlib')
const load = () => import('../script/resources.mjs')

test('resource selection follows the existing HDC platform and architecture mapping', async () => {
  const { deviceArchives } = await load()
  for (const [platform, arch, name] of [
    ['win32', 'x64', 'win-x64'], ['darwin', 'arm64', 'mac-arm64'],
    ['darwin', 'x64', 'mac-x64'], ['linux', 'x64', 'mac-x64'],
  ]) {
    const [hdc, sdk] = deviceArchives(platform, arch)
    assert.equal(hdc.directory, 'hdc')
    assert.equal(hdc.target, name)
    assert.equal(hdc.version, '26.0.0.38')
    assert.equal(new URL(hdc.url).hostname, 'contentcenter-drcn.dbankcdn.cn')
    assert.ok(hdc.size > 4 * 1024 * 1024)
    assert.match(hdc.noticeSha256, /^[a-f0-9]{64}$/)
    const pair = name === 'win-x64' ? ['hdc.exe', 'libusb_shared.dll'] : ['hdc', 'libusb_shared.dylib']
    assert.deepEqual(Object.keys(hdc.sizes).sort(), pair)
    assert.deepEqual(Object.keys(hdc.members).sort(), pair)
    assert.equal(sdk.directory, 'uitestkit_sdk')
    const { wheel } = require('../vendor/native-video/manifest.json')
    const { UiDriver } = require('@scrcpy-plus/hdc-client')
    assert.equal(sdk.size, wheel.size)
    assert.equal(sdk.url, wheel.url)
    assert.equal(sdk.sha256, wheel.sha256)
    assert.equal(sdk.version, UiDriver.bundledAgentVersion)
    assert.equal(require('../vendor/harmony-host/members.json')[sdk.sha256][UiDriver.bundledAgentFile],
      UiDriver.bundledAgentSha256)
    assert.deepEqual(Object.keys(sdk.sizes).sort(), Object.keys(require('../vendor/harmony-host/members.json')[sdk.sha256]).sort())
    assert.deepEqual(sdk.sourcePaths, {
      'uitest_agent_v1.1.3.so': 'devicetest/res/prototype/native/uitest_agent_v1.1.3.so',
      'xdevice-devicetest-LICENSE': 'xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE',
    })
    for (const archive of [hdc, sdk]) {
      assert.match(archive.sha256, /^[a-f0-9]{64}$/)
    }
  }
  assert.throws(() => deviceArchives('win32', 'arm64'), /No HDC archive/)
})

function toolchainsZip(entries, prefix = 'toolchains/') {
  const files = [], directory = []
  let offset = 0
  for (const [file, data] of entries) {
    const name = Buffer.from(prefix + file)
    const bytes = Buffer.from(data)
    const compressed = deflateRawSync(bytes)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(bytes), 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    local.copy(central, 6, 4, 30)
    central.writeUInt32LE(offset, 42)
    files.push(local, name, compressed)
    directory.push(central, name)
    offset += local.length + name.length + compressed.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, ...directory, end])
}

test('SDK upgrade extracts only the verified HDC pair and preserves the old set on failure', async t => {
  const { prepareArchive, deviceArchives } = await load()
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hdc sdk '))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  const zip = path.join(root, 'sdk.zip')
  for (const platform of ['win32', 'darwin']) {
    const [pin] = deviceArchives(platform, 'x64')
    const [bin, usb] = platform === 'win32' ? ['hdc.exe', 'libusb_shared.dll'] : ['hdc', 'libusb_shared.dylib']
    const output = path.join(root, platform)
    const dir = path.join(output, 'hdc')
    const pair = [[bin, 'official'], [usb, 'original']]
    const install = async (entries, overrides) => {
      const data = toolchainsZip(entries)
      await fs.writeFile(zip, data)
      return prepareArchive(output, {
        ...pin, url: pathToFileURL(zip).href, size: data.length, sha256: sha(data),
        sizes: { [bin]: 8, [usb]: 8 }, members: { [bin]: sha('official'), [usb]: sha('original') },
        ...overrides,
      })
    }
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, bin), 'old')
    await assert.rejects(install(pair, { size: toolchainsZip(pair).length + 1 }), /checksum mismatch/)
    await assert.rejects(install(pair.slice(0, 1)), /missing/)
    await assert.rejects(install([...pair, pair[0]]), /Duplicate/)
    await assert.rejects(install([pair[0], [usb, 'modified']]), /integrity/)
    assert.equal(await fs.readFile(path.join(dir, bin), 'utf8'), 'old')
    await install([...pair, ['extra-tool', 'unrelated'], ['hdc/other', 'extra']])
    assert.equal(await fs.readFile(path.join(dir, bin), 'utf8'), 'official')
    const expected = platform === 'win32' ? require('../vendor/harmony-host/libusb/manifest.json') : null
    const names = [bin, usb, ...Object.keys(expected?.materials ?? {})]
    assert.deepEqual((await fs.readdir(dir)).sort(), names.sort())
    assert.equal(sha(await fs.readFile(path.join(dir, usb))), expected?.targets['win-x64'][usb] ?? sha('original'))
    if (platform === 'darwin' && process.platform !== 'win32') assert.ok((await fs.stat(path.join(dir, bin))).mode & 0o100)

    // The SDK pair survives clean builds. Never put the Windows replacement in the SDK cache.
    const cache = path.join(output, 'hdc-cache', pin.target)
    assert.deepEqual((await fs.readdir(cache)).sort(), [bin, usb].sort())
    assert.equal(await fs.readFile(path.join(cache, usb), 'utf8'), 'original')
    const offline = { url: pathToFileURL(path.join(root, 'absent.zip')).href }
    const previous = await fs.stat(path.join(dir, bin))
    await install(pair, offline)
    assert.equal((await fs.stat(path.join(dir, bin))).ino, previous.ino)
    await fs.rm(dir, { recursive: true })
    await install(pair, offline)
    assert.deepEqual((await fs.readdir(dir)).sort(), names.sort())
    assert.equal(sha(await fs.readFile(path.join(dir, usb))), expected?.targets['win-x64'][usb] ?? sha('original'))
    await fs.writeFile(path.join(dir, bin), 'outdated')
    await fs.writeFile(path.join(cache, usb), 'tampered')
    await assert.rejects(install(pair, offline))
    assert.equal(await fs.readFile(path.join(dir, bin), 'utf8'), 'outdated')
    await install(pair)
    assert.equal(await fs.readFile(path.join(cache, usb), 'utf8'), 'original')
    assert.equal(await fs.readFile(path.join(dir, bin), 'utf8'), 'official')
    if (expected) {
      await fs.unlink(path.join(dir, 'libusb-source.zip'))
      await install(pair, offline)
      assert.equal(sha(await fs.readFile(path.join(dir, 'libusb-source.zip'))), expected.materials['libusb-source.zip'])
    }
  }
})

test('Hypium verifies every selected member before replacing a cached agent', async t => {
  const { deviceArchives, prepareArchive } = await load()
  const [, kit] = deviceArchives('win32', 'x64')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hypium zip '))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const zip = path.join(root, 'kit.zip')
  const directory = path.join(root, kit.directory)
  const agent = 'uitest_agent_v1.1.3.so'
  const selected = [[agent, 'current'], ['xdevice-devicetest-LICENSE', 'license']]
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  const install = async (entries, overrides = {}) => {
    const data = toolchainsZip(entries.map(([file, text]) => [kit.sourcePaths[file] ?? file, text]), '')
    await fs.writeFile(zip, data)
    return prepareArchive(root, {
      ...kit, url: pathToFileURL(zip).href, size: data.length, sha256: sha(data),
      members: Object.fromEntries(selected.map(([file, text]) => [file, sha(text)])),
      sizes: Object.fromEntries(selected.map(([file, text]) => [file, text.length])),
      ...overrides,
    })
  }
  await fs.mkdir(directory)
  const output = path.join(directory, agent)
  await fs.writeFile(output, 'previous')
  const minimum = path.join(directory, 'minUiTestVersion.txt')
  const readme = path.join(directory, 'README.md')
  await fs.writeFile(minimum, '4.1.4.0')
  await fs.writeFile(readme, 'user notes')
  await assert.rejects(install(selected, { sizes: {} }), /member pins/)
  await assert.rejects(install(selected, { sourcePaths: { [agent]: agent } }), /member pins/)
  await assert.rejects(install(selected, { sourcePaths: { [agent]: agent, 'xdevice-devicetest-LICENSE': agent } }), /member pins/)
  await assert.rejects(install(selected, { members: { [agent]: sha('current') } }), /member pins/)
  await assert.rejects(install(selected.slice(0, 1)), /missing/)
  await assert.rejects(install([['other/' + agent, 'current'], selected[1]]), /missing/)
  await assert.rejects(install([...selected, selected[0]]), /Duplicate/)
  for (const [name] of selected) {
    await assert.rejects(install(selected.map(([file, text]) => [file, file === name ? 'x'.repeat(text.length) : text])), /integrity/)
    assert.equal(await fs.readFile(output, 'utf8'), 'previous')
  }
  assert.equal(await fs.readFile(minimum, 'utf8'), '4.1.4.0')
  const wheel = await install([...selected, ['uitest_agent_v1.1.0.so', 'unused'], ['other/' + agent, 'wrong']])
  assert.deepEqual(wheel, await fs.readFile(zip))
  assert.deepEqual((await fs.readdir(directory)).sort(), ['README.md', ...selected.map(([file]) => file)].sort())
  assert.equal(await fs.readFile(output, 'utf8'), 'current')
  await fs.writeFile(minimum, '4.1.4.0')
  await install(selected, { url: pathToFileURL(path.join(root, 'absent.whl')).href })
  await assert.rejects(fs.stat(minimum), { code: 'ENOENT' })
  assert.equal(await fs.readFile(readme, 'utf8'), 'user notes')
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
  const archive = {
    url, directory: 'hdc', sha256: createHash('sha256').update(zip).digest('hex'),
    members: { fixture: createHash('sha256').update('device resource\n').digest('hex') },
    sizes: { fixture: 16 },
  }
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
  // Device kit files are data on the desktop, even with a ZIP execute bit.
  if (process.platform !== 'win32') assert.equal((await fs.stat(installed)).mode & 0o111, 0)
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
