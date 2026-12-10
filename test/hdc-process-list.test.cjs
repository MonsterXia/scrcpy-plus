const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const top = 'top -b -n 1 -o pid -o %cpu -o time+ -o res -o user -o name -o args'

function fixture(read) {
  const handlers = new Map()
  const base = load('src/main/lib/hdc/base.ts', {
    'share/main/lib/util': { handleEvent: (name, fn) => handlers.set(name, fn) },
    'share/common/log': () => ({ debug() {} }),
  })
  const calls = []
  base.init({
    options: { host: '127.0.0.1', port: 8710 },
    getTarget(device) {
      return {
        async shell(command) {
          calls.push([device, command])
          return { readAll: async () => Buffer.from(await read(device)) }
        },
      }
    },
  })
  return {
    calls, scoped: base.getProcesses,
    async desktop(key) {
      const { generation } = base.bindHdcRoute(key)
      const { rows, scope } = await handlers.get('getProcesses')(key, { connectionGeneration: generation })
      assert.equal(scope.connectionGeneration, generation)
      return rows
    },
  }
}

test('desktop IPC skips top summaries and keeps row order, partial columns and arguments', async () => {
  const f = fixture(() => [
    'Tasks: 2', '  PID %CPU TIME+ RES USER NAME ARGS',
    ' 41  0.5 0:02 3M user demo /system/demo   --label\talpha', '', '42 1',
  ].join('\r\n'))
  assert.deepEqual(await f.desktop('test-a'), [
    { pid: '41', '%cpu': '0.5', 'time+': '0:02', res: '3M', user: 'user', name: 'demo', args: '/system/demo --label alpha' },
    { pid: '42', '%cpu': '1', 'time+': '', res: '', user: '', name: '', args: '' },
  ])
  assert.deepEqual(f.calls, [['test-a', top]])
})

test('scoped reads preserve empty and headerless results and send one command per request', async () => {
  const f = fixture(() => { throw Error('unexpected desktop transport') })
  for (const [response, pids] of [
    ['', []], ['PID %CPU\n', []], ['no heading\n5 partial', ['5']],
    ['no heading\n5 partial\n', []],
  ]) {
    const commands = []
    const scoped = { deviceKey: 'test-b', shell: async cmd => { commands.push(cmd); return response } }
    assert.deepEqual((await f.scoped('test-b', scoped)).map(p => p.pid), pids)
    assert.deepEqual(commands, [top])
    await assert.rejects(f.scoped('test-a', scoped), /mismatch/)
    assert.equal(commands.length, 1)
  }
  assert.deepEqual(f.calls, [])
})

test('a disconnected IPC request does not replay or consume a concurrent device result', async () => {
  let fail
  const failed = new Promise((_resolve, reject) => { fail = reject })
  let available = false
  const f = fixture(device => device === 'test-a' && !available ? failed : 'PID\n7 0')
  const first = f.desktop('test-a')
  assert.equal((await f.desktop('test-b'))[0].pid, '7')
  fail(Error('target disconnected'))
  await assert.rejects(first, /target disconnected/)
  available = true
  assert.equal((await f.desktop('test-a'))[0].pid, '7')
  assert.deepEqual(f.calls, [['test-a', top], ['test-b', top], ['test-a', top]])
})

test('only the exact normalized sampling command is hidden from its own snapshot', async () => {
  const f = fixture(() => [
    'PID %CPU TIME+ RES USER NAME ARGS',
    '10 0 0:01 1M user demo demo --flag',
    '11 0 0:01 1M shell top ' + top.replace(' -n', '   -n'),
    '12 0 0:01 1M shell top ' + top + ' --extra',
  ].join('\n'))
  assert.deepEqual((await f.desktop('test-a')).map(row => row.pid), ['10', '12'])
})
