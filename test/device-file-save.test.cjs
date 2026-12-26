// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const childProcess = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { buildSync } = require('esbuild')

const code = buildSync({
  entryPoints: ['src/main/lib/devices/deviceFileSave.ts'],
  bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
}).outputFiles[0].text

function load({ link = fs.link, execFile = childProcess.execFile } = {}) {
  const compiled = { exports: {} }
  new Function('module', 'exports', 'require', code)(compiled, compiled.exports, name => {
    if (name === 'node:child_process') return { ...childProcess, execFile }
    if (name === 'node:fs/promises') return { ...fs, link }
    return require(name)
  })
  return compiled.exports.publishDownloadedFile
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-save-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const stage = path.join(directory, 'stage')
  await fs.mkdir(stage)
  const staged = path.join(stage, 'download')
  await fs.writeFile(staged, 'complete download')
  return {
    staged,
    destination: path.join(directory, "中文 O'Neil $(name).txt"),
    signal: new AbortController().signal,
  }
}

async function linksUnsupported() {
  throw Object.assign(new Error('Hard links unsupported'), { code: 'ENOTSUP' })
}

const nativeHost = ['darwin', 'linux', 'win32'].includes(process.platform)

test('publishes a completed stage by hard link when supported', async t => {
  const { staged, destination, signal } = await fixture(t)
  await load()(staged, destination, signal)
  assert.equal(await fs.readFile(destination, 'utf8'), 'complete download')
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})

test('falls back to publishing the complete file with its exact name', { skip: !nativeHost }, async t => {
  const { staged, destination, signal } = await fixture(t)
  await load({ link: linksUnsupported })(staged, destination, signal)
  assert.equal(await fs.readFile(destination, 'utf8'), 'complete download')
  await assert.rejects(fs.lstat(staged), { code: 'ENOENT' })
})

test('the fallback preserves a file created concurrently at the destination', { skip: !nativeHost }, async t => {
  const { staged, destination, signal } = await fixture(t)
  const publish = load({
    async link() {
      await fs.writeFile(destination, 'concurrent file', { flag: 'wx' })
      await linksUnsupported()
    },
  })
  await assert.rejects(publish(staged, destination, signal), { code: 'exists' })
  assert.equal(await fs.readFile(destination, 'utf8'), 'concurrent file')
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})

test('a cancellation before fallback keeps the verified stage and destination untouched', async t => {
  const { staged, destination } = await fixture(t)
  const controller = new AbortController()
  const publish = load({
    async link() {
      controller.abort()
      await linksUnsupported()
    },
  })
  await assert.rejects(publish(staged, destination, controller.signal), { name: 'AbortError' })
  await assert.rejects(fs.lstat(destination), { code: 'ENOENT' })
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})

test('the native rename fallback revalidates the staged file before launching a helper', async t => {
  const { staged, destination, signal } = await fixture(t)
  const calls = []
  const publish = load({
    async link() { calls.push('link'); await linksUnsupported() },
    execFile() { assert.fail('a changed stage must not start a helper') },
  })
  await assert.rejects(publish(staged, destination, signal, async () => {
    calls.push('verify')
    throw new Error('stage moved')
  }), /stage moved/)
  assert.deepEqual(calls, ['link', 'verify'])
  await assert.rejects(fs.lstat(destination), { code: 'ENOENT' })
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})

test('keeps the verified stage when no native helper is available', { skip: !nativeHost }, async t => {
  const { staged, destination, signal } = await fixture(t)
  const publish = load({
    link: linksUnsupported,
    execFile(_file, _args, _options, done) {
      done(Object.assign(new Error('Helper unavailable'), { code: 'ENOENT' }))
    },
  })
  await assert.rejects(publish(staged, destination, signal), { code: 'publishUnsupported' })
  await assert.rejects(fs.lstat(destination), { code: 'ENOENT' })
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})

test('reports an unconfirmed outcome when the native helper loses its acknowledgement', { skip: !nativeHost }, async t => {
  const { staged, destination, signal } = await fixture(t)
  const publish = load({
    link: linksUnsupported,
    execFile(_file, _args, _options, done) {
      done(Object.assign(new Error('Helper exited'), { signal: 'SIGKILL' }))
    },
  })
  await assert.rejects(publish(staged, destination, signal), { code: 'downloadRecovery' })
  await assert.rejects(fs.lstat(destination), { code: 'ENOENT' })
  assert.equal(await fs.readFile(staged, 'utf8'), 'complete download')
})
