const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')
function loadRecovery() {
  const file = path.resolve(__dirname, '../src/main/lib/hdc/controlRecovery.ts')
  const mod = new Module(file, module)
  mod.paths = Module._nodeModulePaths(path.dirname(file))
  mod._compile(buildSync({ entryPoints: [file], bundle: true, platform: 'node', write: false }).outputFiles[0].text, file)
  return mod.exports.ControlRecovery
}
const ControlRecovery = loadRecovery()
const boot = '88ef1f2e-abcd-4000-9abc-0123456789ab'
function fixture(beforeSignalDispatch, marker = boot) {
  let pid = '123', start = '500', peers = false, removed = false, valid = true, socketFailure, processFailure
  const commands = []
  const recovery = new ControlRecovery(async (cmd, beforeWrite) => {
    commands.push(cmd)
    if (cmd.startsWith('cat /proc/sys/kernel/random/boot_id') || cmd.startsWith('uptime -s')) {
      if (cmd.startsWith('cat ') && marker !== boot) return 'Permission denied'
      return marker + (cmd.includes('&&') ? '\nCONTROL_READ_COMPLETE' : '')
    }
    if (cmd.endsWith('&& echo CONTROL_RESTARTED')) return 'CONTROL_RESTARTED'
    if (cmd.startsWith('ps -ef')) {
      if (processFailure !== undefined) return processFailure
      const output = valid ? 'UID PID PPID C STIME TTY TIME CMD\n' + (removed ? '' : `shell ${pid} 1 0 00:00 ? 00:00:00 uitest start-daemon singleness\nshell 456 1 0 00:00 ? 00:00:00 uitest start-daemon singleness --extension-name other.so`) : '[Fail] offline'
      return output + (cmd.includes('&&') && valid ? '\nCONTROL_READ_COMPLETE\n' : '')
    }
    if (cmd.startsWith('cat /proc/') && cmd.endsWith('/stat')) return `${pid} (uitest) S ${'0 '.repeat(18)}${start} 0 0`
    if (cmd.startsWith('cat /proc/net/tcp')) {
      const header = '  sl local_address rem_address st\n'
      const ipv4 = header + (peers ? ' 0: 00000000:1F4C 0100007F:ABCD 01\n' : ' 0: 00000000:1F4C 00000000:0000 0A\n')
      if (cmd === 'cat /proc/net/tcp /proc/net/tcp6') return ipv4 + (socketFailure ?? header)
      if (cmd.includes('/tcp6') && socketFailure !== undefined) return socketFailure
      return (cmd.includes('/tcp6') ? header : ipv4) + 'CONTROL_READ_COMPLETE\n'
    }
    if (cmd.includes('kill -9')) {
      beforeSignalDispatch?.()
      beforeWrite?.()
      removed = true
      return 'stopped'
    }
    throw new Error(`Unexpected command ${cmd}`)
  })
  return { recovery, commands, removed: () => removed, set: changes => {
    if ('pid' in changes) pid = changes.pid
    if ('start' in changes) start = changes.start
    if ('peers' in changes) peers = changes.peers
    if ('valid' in changes) valid = changes.valid
    if ('removed' in changes) removed = changes.removed
    if ('socketFailure' in changes) socketFailure = changes.socketFailure
    if ('processFailure' in changes) processFailure = changes.processFailure
  } }
}

test('recovery stops only the previously observed control process and confirms its disappearance', async () => {
  const f = fixture()
  await f.recovery.remember()
  await f.recovery.reset()
  const kills = f.commands.filter(cmd => cmd.includes('kill -9'))
  assert.equal(kills.length, 1)
  assert.match(kills[0], /kill -9 123/)
  assert.doesNotMatch(kills[0], /kill -9 456|pidof|killall/)
  assert.ok(f.commands.findLastIndex(cmd => cmd.startsWith('ps -ef')) > f.commands.indexOf(kills[0]))
})

for (const marker of [boot, '2026-12-18 10:59:59']) test(
  'device rechecks boot, process, both control tables and native socket before each recovery write: ' + marker,
  { skip: process.platform === 'win32' }, async () => {
    const { spawnSync } = require('node:child_process')
    const f = fixture(undefined, marker)
    const header = 'UID PID PPID C STIME TTY TIME CMD'
    const daemon = 'shell 123 1 0 00:00 ? 00:00:00 uitest start-daemon singleness'
    const inventory = present => header + (present ? '\n' + daemon : '')
    const reply = present => inventory(present) + '\nCONTROL_READ_COMPLETE'
    f.set({ processFailure: reply(true) })
    await f.recovery.remember(true)
    const next = new ControlRecovery(async (cmd, check) => {
      if (f.commands.some(command => command.endsWith('&& echo CONTROL_RESTARTED'))) {
        if (cmd.startsWith('ps -ef')) return reply(true).replace('shell 123 ', 'shell 456 ')
        if (cmd === 'cat /proc/456/stat') return '456 (uitest) S ' + '0 '.repeat(18) + '600'
      }
      if (cmd.startsWith('ps -ef')) f.set({ processFailure: reply(!f.removed()) })
      return f.recovery.run(cmd, check)
    })
    await next.restartRetired(f.recovery, () => {}, async () => true, () => {})
    const scripts = f.commands.filter(cmd => cmd.startsWith('check_unix()'))
    assert.equal(scripts.length, 2)
    for (const [index, script] of scripts.entries()) {
      // Strip the device action completely. Only the guard runs on this host.
      const action = index ? 'uitest start-daemon singleness && echo CONTROL_RESTARTED' : 'kill -9 123 && echo stopped'
      assert.ok(script.endsWith(action))
      const guard = script.slice(0, -action.length)
      assert.doesNotMatch(guard, /\bkill\b/)
      const input = `ps() { echo "$PROCESSES"; }
uptime() { echo "$BOOT_ID"; return "$READ_STATUS"; }
cat() {
  case "$1" in
    /proc/sys/kernel/random/boot_id) echo "$BOOT_ID"; return "$READ_STATUS";;
    /proc/123/stat) echo "123 (uitest) S ${'0 '.repeat(18)}$STARTED";;
    /proc/net/tcp) echo "$TCP";;
    /proc/net/tcp6) echo "$TCP6";;
    /proc/net/unix) echo "$SOCKETS";;
    *) exit 1;;
  esac
}
${guard}echo ALLOWED`
      const table = 'sl local_address rem_address st'
      const sockets = 'Num RefCount Protocol Flags Type St Inode Path'
      const run = extra => spawnSync('/bin/sh', ['-s'], { input, encoding: 'utf8', timeout: 3000, env: {
        PROCESSES: inventory(!index), BOOT_ID: marker, READ_STATUS: '0', STARTED: '500', TCP: table, TCP6: table, SOCKETS: sockets, ...extra,
      } })
      assert.equal(run({}).stdout.trim(), 'ALLOWED')
      for (const change of [
        { BOOT_ID: 'other' }, { READ_STATUS: '1' }, { PROCESSES: inventory(index) }, { TCP6: 'incomplete' },
        { TCP: table + '\n0: 0100007F:1234 0100007F:1F4C 01' },
        { SOCKETS: sockets + '\n0: 2 0 10000 1 1 888 @scrcpy_grpc_socket' },
        ...(!index ? [{ STARTED: '700' }] : []),
      ]) assert.equal(run(change).status, 1, JSON.stringify(change))
    }
  })
for (const change of [{ pid: '999' }, { start: '999' }, { peers: true }, { valid: false }]) {
  test(`recovery refuses changed or shared device state ${JSON.stringify(change)}`, async () => {
    const f = fixture(); await f.recovery.remember(); f.set(change)
    await assert.rejects(f.recovery.reset())
    assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
  })
}
test('missing old process is confirmed without killing a replacement or requiring a stop reply', async () => {
  const f = fixture(); await f.recovery.remember(); f.set({ removed: true })
  await f.recovery.reset()
  assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
})
test('unrecorded control service cannot be terminated by automatic recovery', async () => {
  const f = fixture()
  await assert.rejects(f.recovery.reset())
  assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
})

for (const socketFailure of [
  'cat: /proc/net/tcp6: Permission denied\n',
  ' sl local_address remote_address st\n',
  ' sl local_address remote_address st\nmalformed peer row\nCONTROL_READ_COMPLETE\n',
]) {
  test(`unconfirmed IPv6 inventory refuses termination: ${socketFailure.split('\n')[0]}`, async () => {
    const f = fixture(); await f.recovery.remember(); f.set({ socketFailure })
    await assert.rejects(f.recovery.reset(), /inventory unconfirmed/)
    assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
  })
}
test('a truncated process listing is not proof that the old daemon has exited', async () => {
  const f = fixture(); await f.recovery.remember()
  f.set({ processFailure: 'UID PID PPID C STIME TTY TIME CMD\n' })
  await assert.rejects(f.recovery.reset(), /inventory unconfirmed/)
  assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
})

test('JPEG cleanup needs a recorded owner and exactly one peer across both address families', async () => {
  const previous = fixture()
  const current = fixture()
  await current.recovery.remember()
  const verify = () => current.recovery.verifyCaptureOwner(previous.recovery)
  await assert.rejects(verify(), /ownership unconfirmed/)
  await previous.recovery.remember()
  await assert.rejects(verify(), /ownership unconfirmed/) // Listener only.
  current.set({ socketFailure: ' sl local_address remote_address st\n' +
    ' 0: 00000000000000000000000001000000:1F4C 00000000000000000000000001000000:ABCD 01\nCONTROL_READ_COMPLETE\n' })
  await current.recovery.verifyCaptureOwner(current.recovery) // A retry on the same driver.
  await assert.rejects(verify(), /ownership unconfirmed/) // A new route requires boot evidence.
  await previous.recovery.remember(true)
  await current.recovery.remember(true)
  await verify()
  current.set({ peers: true })
  await assert.rejects(verify(), /ownership unconfirmed/)
  current.set({ peers: false, start: '900' })
  await assert.rejects(verify(), /ownership unconfirmed/)
  assert.equal(current.commands.some(cmd => cmd.includes('kill ')), false)
})

test('a stat response for a different PID cannot identify the listed control process', async () => {
  const f = fixture()
  f.set({ processFailure: 'UID PID PPID C STIME TTY TIME CMD\n' +
    'shell 987 1 0 00:00 ? 00:00:00 uitest start-daemon singleness\nCONTROL_READ_COMPLETE\n' })
  await assert.rejects(f.recovery.remember(), /identity unconfirmed/)
  assert.equal(f.commands.at(-1), 'cat /proc/987/stat')
})

for (const state of ['01', '0A']) {
  test(`complete IPv6 inventory distinguishes a peer from a listener (${state})`, async () => {
    const f = fixture(); await f.recovery.remember()
    f.set({ socketFailure: ' sl local_address remote_address st\n' +
      ` 0: 00000000000000000000000001000000:1F4C 00000000000000000000000001000000:ABCD ${state}\nCONTROL_READ_COMPLETE\n` })
    if (state === '01') {
      await assert.rejects(f.recovery.reset(), /another connection/)
      assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
    } else {
      await f.recovery.reset()
      assert.equal(f.commands.filter(cmd => cmd.includes('kill -9')).length, 1)
    }
  })
}

test('cancellation after socket inventory prevents the destructive reset command', async () => {
  const f = fixture()
  await f.recovery.remember()
  await assert.rejects(f.recovery.reset(() => {
    assert.ok(f.commands.some(cmd => cmd.startsWith('cat /proc/net/tcp6')))
    throw new Error('Request retired')
  }), /Request retired/)
  assert.equal(f.commands.some(cmd => cmd.includes('kill -9')), false)
})

test('the signal write rechecks validity after transport setup', async () => {
  let valid = true
  const f = fixture(() => { valid = false })
  await f.recovery.remember()
  await assert.rejects(f.recovery.reset(() => {
    if (!valid) throw new Error('Request retired before dispatch')
  }), /Request retired before dispatch/)
  assert.equal(f.removed(), false)
})
