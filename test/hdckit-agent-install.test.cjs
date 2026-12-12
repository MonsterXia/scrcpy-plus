// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const { test } = require('node:test')
const { UiDriver } = require('hdckit')
const exec = promisify(execFile)

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-install-'))
  t.after(() => fs.rm(root, { force: true, recursive: true }))
  const original = path.join(root, 'agent.so')
  const candidate = path.join(root, 'sdk.so')
  await fs.writeFile(original, 'UITEST_AGENT_LIBRARY@v1.1.0\n')
  await fs.writeFile(candidate, 'UITEST_AGENT_LIBRARY@v1.1.1\n')
  const target = {
    async sendFile(local, remote) {
      assert.ok(remote.startsWith('/data/local/tmp/'))
      const destination = remote.replace('/data/local/tmp', root)
      await fs.copyFile(local, destination)
    },
  }
  const driver = new UiDriver(target, candidate, '1.1.1')
  driver.shell = async command => {
    const local = command.replaceAll('/data/local/tmp', '"$1"')
    const script = 'pidof() { return 1; };\n' + local
    const { stdout } = await exec('/bin/sh', ['-c', script, 'fixture', root])
    return stdout
  }
  return { root, original, candidate, target, driver }
}
const posix = { skip: process.platform === 'win32' }

test('a changed cached agent is rejected before staging or transferring it', async () => {
  const target = { sendFile: () => assert.fail('unexpected transfer') }
  const driver = new UiDriver(target, __filename, '1.1.0', UiDriver.bundledAgentSha256)
  const replies = ['absent', 'UITEST_AGENT_MISSING']
  await assert.rejects(driver.updateSdk(async () => replies.shift(),
    () => assert.fail('unexpected staging')), /Unexpected cached UITest agent/)
})

test('failed agent upload retains the installed agent and removes partial staging', posix, async t => {
  const f = await fixture(t)
  const original = await fs.readFile(f.original)
  const send = f.target.sendFile
  const failure = new Error('interrupted transfer')
  f.target.sendFile = async (...args) => { await send(...args); throw failure }
  await assert.rejects(f.driver.updateSdk(), e => e === failure)
  assert.deepEqual(await fs.readFile(f.original), original)
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
})

test('successful installation publishes the requested bytes and releases staging', posix, async t => {
  const f = await fixture(t)
  await f.driver.updateSdk()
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
    await assert.rejects(f.driver.updateSdk())
    assert.deepEqual(await fs.readFile(f.original), scenario === 'changed destination' ? replacement : prior)
    if (scenario === 'busy publisher') await fs.rmdir(lock)
    assert.deepEqual((await fs.readdir(f.root)).sort(), ['agent.so', 'sdk.so'])
  })
}
