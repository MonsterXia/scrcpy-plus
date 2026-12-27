// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseLogExceptions } = require('./helpers/load-automation.cjs')('src/common/logExceptions.ts')

const record = (message, other = {}) => Object.freeze({
  pid: 42, tid: 7, tag: 'AndroidRuntime', level: 6, date: new Date(1000), message, ...other,
})
const header = 'FATAL EXCEPTION: main'
const reason = 'java.lang.IllegalStateException: sample'
const frame = '    at example.Main.start(Main.java:42)'

test('logcat retains the exact interleaved rows, repeats, causes and source order', () => {
  const rows = Object.freeze([
    record(header), record(header, { pid: 43 }),
    record('Process: demo.app:worker, PID: 42'),
    record(reason, { pid: 43 }), record(reason),
    record(frame), record(frame, { pid: 43 }), record(frame),
    record('Caused by: java.lang.Exception: test'), record(frame),
    record(header), record(reason), record(frame),
  ])
  const groups = parseLogExceptions(rows)
  assert.deepEqual(groups.map(g => [g.kind, g.indices]), [
    ['crash', [0, 2, 4, 5, 7, 8, 9]], ['crash', [1, 3, 6]], ['crash', [10, 11, 12]],
  ])
  assert.deepEqual(groups[0], {
    kind: 'crash', pid: 42, tid: 7, time: 1000, tag: 'AndroidRuntime',
    processName: 'demo.app:worker', processLabel: '42', summary: reason,
    lines: [header, 'Process: demo.app:worker, PID: 42', reason, frame, frame, 'Caused by: java.lang.Exception: test', frame],
    indices: [0, 2, 4, 5, 7, 8, 9],
  })
})

test('separate traces in one multiline record expose only their own lines', () => {
  const first = ['TypeError: first', ' at run (a.ets:1:2)']
  const second = ['Error: second', ' at run (b.ets:1:2)']
  const groups = parseLogExceptions([record([...first, 'ordinary error', ...second].join('\n'))])
  assert.deepEqual(groups.map(g => g.lines), [first, second])
  assert.deepEqual(groups.map(g => g.indices), [[0], [0]])
})

test('HiLog multiline messages and individual continuations share the same classification', () => {
  const lines = ['Error name: TypeError', 'Error message: invalid value', 'Stacktrace:', '    at run (Index.ets:4:9)']
  const hilog = message => record(message, { tag: 'JsRuntime', processName: 'demo.worker' })
  for (const rows of [[hilog(lines.join('\r\n'))], lines.map(hilog)]) {
    const [trace] = parseLogExceptions(rows)
    assert.equal(trace.kind, 'stack')
    assert.equal(trace.processLabel, 'demo.worker')
    assert.equal(trace.summary, 'TypeError: invalid value')
    assert.deepEqual(trace.indices, rows.map((_, i) => i))
  }
  assert.equal(parseLogExceptions([hilog(['JsCrash: demo.worker', ...lines].join('\n'))])[0].kind, 'crash')
  const [native] = parseLogExceptions([hilog('Reason:Signal:SIGSEGV\nFault thread info:\nTid:7, Name:demo\n#00 pc 0000c413 /lib/example.so')])
  assert.equal(native.kind, 'crash')
})

test('keywords, levels and ordinary errors are insufficient; interrupted chains stay partial', () => {
  assert.deepEqual(parseLogExceptions([
    record('Received FATAL EXCEPTION: main'), record('Error: offline'),
    record('crash', { level: 7 }), record('Crash statistics unavailable'),
    record([header, reason, frame].join('\n'), { level: 4 }),
  ]), [])
  const rows = [record(header), record('Retry succeeded'), record(frame), record(header)]
  assert.deepEqual(parseLogExceptions(rows).map(g => [g.kind, g.indices]), [
    ['partial', [0]], ['partial', [2]], ['partial', [3]],
  ])
  assert.equal(parseLogExceptions([record(reason), record(frame)])[0].kind, 'stack')
})

test('do not stitch across threads, processes, tags, invalid time or gaps in retained history', () => {
  for (const changed of [{ pid: 1 }, { tid: 8 }, { tag: 'Other' }, { processName: 'other' },
    { date: new Date(999) }, { date: new Date(3001) }, { date: 'invalid' }]) {
    const groups = parseLogExceptions([record(header), record(reason), record(frame, changed)])
    assert.ok(groups.length)
    assert.ok(groups.every(g => g.kind === 'partial'))
  }
  const conflict = [record(header), record('Process: other, PID: 77'), record(reason), record(frame)]
  assert.deepEqual(parseLogExceptions(conflict).map(g => g.kind), ['partial', 'stack'])
})
