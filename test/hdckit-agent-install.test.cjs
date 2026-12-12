// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync } = require('node:fs')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const { test } = require('node:test')
const { UiDriver } = require('hdckit')
const exec = promisify(execFile)
const shell = process.platform === 'win32'
  ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git/usr/bin/sh.exe')
  : '/bin/sh'
const posix = { skip: process.platform === 'win32' && !existsSync(shell) && 'Git for Windows sh unavailable' }
const archives = process.env.SCRCPY_PLUS_HARMONY_DEVICE_ARCHIVES

// Optional offline replay with real files. Treat both ELF members strictly as data.
async function sample(version) {
  if (!archives) return Buffer.from(`UITEST_AGENT_LIBRARY@v${version}\n`)
  const { extractPinnedMembers } = await import('../script/lib/pinned-zip.mjs')
  const { deviceArchives } = await import('../script/resources.mjs')
  const [, kit] = deviceArchives('win32', 'x64')
  const wheel = require('../vendor/native-video/manifest.json').wheel
  const current = version === '1.1.0'
  const pin = current ? kit : wheel
  const file = `uitest_agent_v${version}.so`
  const member = current ? file : 'devicetest/res/prototype/native/' + file
  const sha256 = current ? UiDriver.bundledAgentSha256 : '6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53'
  const data = await fs.readFile(path.join(archives, path.basename(pin.url)))
  assert.equal(createHash('sha256').update(data).digest('hex'), pin.sha256)
  return extractPinnedMembers(data, new Map([[member, { file, size: 149685, sha256 }]]))[0].bytes
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-install-'))
  t.after(() => fs.rm(root, { force: true, recursive: true }))
  const original = path.join(root, 'agent.so')
  const candidate = path.join(root, 'sdk.so')
  await fs.writeFile(original, await sample('1.1.0'))
  await fs.writeFile(candidate, await sample('1.1.3'))
  const target = {
    async sendFile(local, remote) {
      assert.ok(remote.startsWith('/data/local/tmp/'))
      const destination = remote.replace('/data/local/tmp', root)
      await fs.copyFile(local, destination)
    },
  }
  const driver = new UiDriver(target, candidate, '1.1.3')
  driver.shell = async command => {
    // Use the fixture as the working directory so Git sh needs no Windows path conversion.
    const local = command.replaceAll('/data/local/tmp', '.')
    const script = 'pidof() { return 1; };\n' + local
    const env = process.platform === 'win32'
      ? { ...process.env, PATH: path.dirname(shell) + path.delimiter + process.env.PATH } : process.env
    const { stdout } = await exec(shell, ['-c', script], { cwd: root, env })
    return stdout
  }
  return { root, original, candidate, target, driver }
}

test('a changed cached agent is rejected before staging or transferring it', async () => {
  const target = { sendFile: () => assert.fail('unexpected transfer') }
  const driver = new UiDriver(target, __filename, '1.1.0', UiDriver.bundledAgentSha256)
  const replies = ['absent', 'UITEST_AGENT_MISSING']
  await assert.rejects(driver.updateSdk(async () => replies.shift(),
    () => assert.fail('unexpected staging')), /Unexpected cached UITest agent/)
})

test('cold installation publishes the requested bytes and releases staging', posix, async t => {
  const f = await fixture(t)
  await fs.unlink(f.original)
  await f.driver.updateSdk()
  assert.deepEqual(await fs.readFile(f.original), await fs.readFile(f.candidate))
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
})

test('interrupted 1.1.0 to 1.1.3 upload preserves the old agent and succeeds on retry', posix, async t => {
  const f = await fixture(t)
  const original = await fs.readFile(f.original)
  const send = f.target.sendFile
  const failure = new Error('interrupted transfer')
  f.target.sendFile = async (...args) => { await send(...args); throw failure }
  await assert.rejects(f.driver.updateSdk(), e => e === failure)
  assert.deepEqual(await fs.readFile(f.original), original)
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
  f.target.sendFile = send
  await f.driver.updateSdk()
  assert.deepEqual(await fs.readFile(f.original), await fs.readFile(f.candidate))
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
})

test('lost publish acknowledgement does not trigger a repeat upload or downgrade on client rollback', posix, async t => {
  const f = await fixture(t)
  const disconnect = new Error('connection closed after publish')
  await assert.rejects(f.driver.updateSdk(f.driver.shell, async command => {
    const reply = await f.driver.shell(command)
    if (command.includes('mv -f ')) throw disconnect
    return reply
  }), e => e === disconnect)
  assert.deepEqual(await fs.readFile(f.original), await fs.readFile(f.candidate))
  f.target.sendFile = () => assert.fail('unexpected transfer')
  const previous = new UiDriver(f.target, undefined, '1.1.0')
  for (const client of [f.driver, previous]) {
    assert.equal(await client.shouldUpdateSdk(true, f.driver.shell), false)
    await client.updateSdk(f.driver.shell, () => assert.fail('unexpected write'))
  }
  assert.deepEqual(await fs.readFile(f.original), await fs.readFile(f.candidate))
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
})

for (const scenario of ['corrupt transfer', 'changed destination', 'active daemon', 'unreadable process list', 'busy publisher']) {
  test(scenario + ' blocks publication and preserves resources', posix, async t => {
    const f = await fixture(t)
    const prior = await fs.readFile(f.original)
    const replacement = Buffer.from('other owner')
    const lock = path.join(f.root, '.scrcpy-plus-agent-publish')
    const upload = f.target.sendFile
    f.target.sendFile = async (local, remote) => {
      await upload(local, remote)
      if (scenario === 'corrupt transfer') await fs.writeFile(remote.replace('/data/local/tmp', f.root), 'partial')
      if (scenario === 'changed destination') await fs.writeFile(f.original, replacement)
      if (scenario === 'busy publisher') await fs.mkdir(lock)
    }
    if (scenario === 'active daemon' || scenario === 'unreadable process list') {
      const shell = f.driver.shell
      const probe = scenario === 'active daemon' ? 'echo 77' : '(echo denied >&2; exit 1)'
      f.driver.shell = command => shell(command.replace('pidof uitest', probe))
    }
    await assert.rejects(f.driver.updateSdk(), error => error.code === 1 && error.cmd.includes('mv -f '))
    assert.deepEqual(await fs.readFile(f.original), scenario === 'changed destination' ? replacement : prior)
    if (scenario === 'busy publisher') await fs.rmdir(lock)
    assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
  })
}
