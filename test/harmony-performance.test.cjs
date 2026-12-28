// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

// Synthetic procfs replies. No target discovery, daemon or device is involved.
const key = 'synthetic-harmony'
const bundle = 'example.synthetic'
const status = 'Name:\tsynthetic\nPid:\t42\nUid:\t20001\t20001\t20001\t20001\nVmRSS:\t  16384 kB\n'
const stat = (start = '1001', state = 'S') =>
  '42 (a ) name) ' + state + ' ' + '0 '.repeat(18) + start + ' 123 456\n'
function reply({ before = stat(), fields = status, argv = bundle + '\n', after = stat() } = {}) {
  return [before, fields, argv, after, 'END'].join('\n#\n')
}

function fixture() {
  const base = load('src/main/lib/hdc/base.ts', {
    'share/main/lib/util': { handleEvent() {} },
    'share/common/log': () => ({ debug() {} }),
  })
  const { readHarmonyProcess } = load('src/main/lib/hdc/processPerformance.ts', { './base': base })
  const calls = []
  let options = { host: '127.0.0.1', port: 8710 }
  const hooks = { read: () => Buffer.from(reply()) }
  base.init({
    get options() { return options },
    getTarget(device) {
      return {
        async shell(command, beforeDispatch, signal) {
          hooks.ready?.()
          beforeDispatch()
          calls.push({ device, command, signal })
          return { readAll: () => hooks.read(), socket: { destroy: () => hooks.destroy?.() } }
        },
      }
    },
  })
  const target = { pid: 42, name: bundle, bundle, generation: base.bindHdcRoute(key).generation }
  return {
    calls, hooks, replace() { options = { ...options } },
    detach() { base.invalidateHdcTarget(key) },
    read: (changes, signal = new AbortController().signal) => readHarmonyProcess(key, { ...target, ...changes }, signal),
  }
}

test('Harmony RSS uses one PID-only request and retains measured zero and start ticks', async () => {
  const f = fixture()
  const sample = { state: 'ok', start: '1001', uid: '20001', rssKiB: 16384 }
  assert.deepEqual(await f.read(), sample)
  assert.equal(f.calls.length, 1)
  const [{ device, command }] = f.calls
  assert.equal(device, key)
  assert.deepEqual(command.match(/\/proc\/42\/\w+/g),
    ['/proc/42/stat', '/proc/42/status', '/proc/42/cmdline', '/proc/42/stat'])
  assert.ok(!command.includes(bundle))
  assert.match(command, /head -n 1/)
  const name = bundle + ':worker'
  f.hooks.read = () => Buffer.from(reply({ fields: status.replace('16384', '0'), argv: name + '\n' }).replaceAll('\n', '\r\n'))
  assert.deepEqual(await f.read({ name }), { ...sample, rssKiB: 0 })
})

test('Harmony RSS shell frames a synthetic proc directory and only emits argv[0]', async t => {
  const { execFileSync } = require('node:child_process')
  const fs = require('node:fs')
  const path = require('node:path')
  const sh = process.platform === 'win32'
    ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git/bin/sh.exe') : '/bin/sh'
  if (!fs.existsSync(sh)) return t.skip('Requires POSIX sh or Git for Windows')
  const cwd = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harmony-rss-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  fs.writeFileSync(path.join(cwd, 'stat'), stat())
  fs.writeFileSync(path.join(cwd, 'status'), status)
  fs.writeFileSync(path.join(cwd, 'cmdline'), bundle + '\0private-option\0')
  const f = fixture()
  let output
  f.hooks.read = () => {
    const command = f.calls.at(-1).command.replaceAll('/proc/42/', './')
    assert.ok(!command.includes('/proc/'))
    output = execFileSync(sh, ['-c', command], { cwd })
    return output
  }
  assert.equal((await f.read()).state, 'ok')
  assert.equal(output.toString().trimEnd(), reply())
})

test('Harmony RSS rejects ambiguous status fields, missing units and malformed framing', async () => {
  const f = fixture()
  for (const fields of [
    status.replace('Pid:', 'PPid:'), status + 'Pid: 42\n', status.replace('Pid:\t42', 'Pid:\t43'), status + 'Tgid: 1\n',
    status.replace('Uid:', 'Gid:'), status.replace('20001', '10001'), status + 'Uid: 1 1 1 1\n',
    status.replace('VmRSS', 'VmHWM'), status + 'VmRSS: 8 kB\n',
    ...['-1 kB', '2 MB', '1 kb', '1', '1\n kB', '9007199254740992 kB'].map(v => status.replace('16384 kB', v)),
  ]) {
    f.hooks.read = () => Buffer.from(reply({ fields }))
    assert.notEqual((await f.read()).state, 'ok', fields)
  }
  for (const text of [reply().slice(0, -3), reply({ before: '42 (bad) S 1\n' }), reply({ before: stat() + stat() }),
    reply({ after: stat('12x') }), reply({ argv: '' }), reply({ argv: bundle }), reply({ argv: bundle + '\nextra\n' })]) {
    f.hooks.read = () => Buffer.from(text)
    assert.notEqual((await f.read()).state, 'ok', text)
  }
})

test('Harmony RSS separates permission, exit and process replacement from unavailable data', async () => {
  const f = fixture()
  for (const [text, state] of [
    [reply({ fields: 'cat: /proc/42/status: Permission denied\n' }), 'denied'],
    [reply({ argv: 'sh: /proc/42/cmdline: Operation not permitted\n' }), 'denied'],
    [reply({ before: 'cat: /proc/42/stat: No such file or directory\n' }), 'gone'],
    [reply({ after: 'cat: /proc/42/stat: No such process\n' }), 'gone'],
    [reply({ fields: 'cat: /proc/42/status: No such file or directory\n' }), 'unavailable'],
    [reply({ argv: 'head: /proc/42/cmdline: No such file or directory\n' }), 'unavailable'],
    [reply({ after: stat('1001', 'Z') }), 'gone'],
    [reply({ after: stat('1002') }), 'changed'],
    [reply({ argv: bundle + '.other\n' }), 'changed'],
    ['unexpected response', 'unavailable'],
  ]) {
    f.hooks.read = () => Buffer.from(text)
    assert.deepEqual(await f.read(), { state })
  }
})

test('Harmony RSS invalid targets, stale generations and already cancelled requests do not dispatch', async () => {
  const f = fixture()
  for (const changes of [
    ...[0, -1, 1.5, 2147483648, '42', '42; id'].map(pid => ({ pid })),
    { name: bundle + '.other' }, { generation: undefined }, { bundle: 'invalid;' },
  ]) assert.deepEqual(await f.read(changes), { state: 'unavailable' })
  assert.deepEqual(await f.read({}, AbortSignal.abort()), { state: 'unavailable' })
  f.detach()
  assert.deepEqual(await f.read(), { state: 'changed' })
  assert.equal(f.calls.length, 0)
})

test('Harmony RSS discards a reply from an old service even on the same host and port', async () => {
  const f = fixture()
  f.hooks.read = () => { f.replace(); return Buffer.from(reply()) }
  assert.deepEqual(await f.read(), { state: 'changed' })
})

test('Harmony RSS cancellation after channel setup prevents the command write', async () => {
  const f = fixture()
  const controller = new AbortController()
  f.hooks.ready = () => controller.abort()
  assert.deepEqual(await f.read({}, controller.signal), { state: 'unavailable' })
  assert.equal(controller.signal.aborted, true)
  assert.equal(f.calls.length, 0)
})

test('Harmony RSS cancellation and target retirement close a pending reply without poisoning later reads', async () => {
  for (const cancel of [true, false]) {
    const f = fixture()
    const controller = new AbortController()
    const started = Promise.withResolvers()
    let destroyed = 0
    f.hooks.read = () => { started.resolve(); return new Promise(() => {}) }
    f.hooks.destroy = () => { destroyed++ }
    const read = f.read({}, controller.signal)
    await started.promise
    if (cancel) controller.abort()
    else f.detach()
    assert.equal(f.calls[0].signal.aborted, true)
    assert.equal(destroyed, 1)
    assert.deepEqual(await read, { state: cancel ? 'unavailable' : 'changed' })
    if (cancel) {
      f.hooks.read = () => Buffer.from(reply())
      assert.equal((await f.read()).state, 'ok')
    }
  }
})

test('Harmony sampling checks both ends of discovery, owns cancels and drops retired replies', async () => {
  const reads = []
  const { createHarmonyProcessSampler } = load('src/main/lib/hdc/processSampler.ts', {
    './processPerformance': { readHarmonyProcess(device, target, signal) {
      const reply = Promise.withResolvers()
      reads.push({ ...reply, device, target, signal })
      return reply.promise
    } },
  })
  const ready = { platform: 'harmony', key, connectionGeneration: 3, state: 'ready' }
  const target = { generation: 3, bundle, pid: 42, name: bundle }
  const ok = { state: 'ok', uid: '20100', start: '2', rssKiB: 12 }
  let device
  const sample = createHarmonyProcessSampler(() => device)
  const owner = new AbortController()
  for (const patch of [{ platform: 'android' }, { key: 'other' }, { state: 'unauthorized' },
    { ambiguousIdentity: true }, { transientIdentity: true }, { connectionGeneration: 4 }]) {
    device = { ...ready, ...patch }
    assert.equal((await sample(owner, key, 'invalid', target)).state, 'changed')
  }
  device = ready
  assert.equal((await sample(owner, key, '', target)).state, 'unavailable')
  assert.equal((await sample(owner, key, 'invalid', null)).state, 'unavailable')
  assert.equal(reads.length, 0)
  const first = sample(owner, key, 'a', target)
  const second = sample(owner, key, 'b', target)
  assert.equal(reads[0].signal.aborted, true)
  reads[0].resolve(ok)
  assert.equal((await first).state, 'unavailable')
  await sample(owner, key, 'a')
  await sample(new AbortController(), key, 'b')
  await sample(owner, 'other', 'b')
  assert.equal(reads[1].signal.aborted, false)
  await sample(owner, key, 'b')
  assert.equal(reads[1].signal.aborted, true)
  reads[1].resolve(ok)
  assert.equal((await second).state, 'unavailable')
  const third = sample(owner, key, 'c', target)
  device = undefined
  reads[2].resolve(ok)
  assert.equal((await third).state, 'changed')
  device = ready
  const fourth = sample(owner, key, 'd', target)
  reads[3].resolve(ok)
  assert.deepEqual(await fourth, ok)
  const last = sample(owner, key, 'e', target)
  owner.abort()
  assert.equal(reads[4].signal.aborted, true)
  reads[4].resolve(ok)
  assert.equal((await last).state, 'unavailable')
  assert.equal((await sample(owner, key, 'f', target)).state, 'unavailable')
  assert.equal(reads.length, 5)
})
