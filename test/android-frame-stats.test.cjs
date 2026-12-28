// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseFrameStats } = load('src/main/lib/devices/androidFrameStats.ts')
const target = { pid: 1628, name: 'com.example.reader', uid: '1010020', user: '10', generation: 1 }
const header = '** Graphics info for pid 1628 [com.example.reader] **'
const clock = 'Uptime: 103540 Realtime: 986453'
const marker = '---PROFILEDATA---'

// Synthetic dumps. The old input timestamp sentinel and extended timeline
// columns belong to unrelated metrics and must not shift FrameCompleted.
const legacy = `Window: com.example.reader/com.example.reader.Home
---PROFILEDATA---
Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,
0,103500000000,103500000000,9223372036854775807,0,103500010000,103500015000,103500016000,103500020000,103500050000,103500060000,103500070000,103507000000,103508000000,
1,103516000000,103516000000,9223372036854775807,0,103516010000,103516015000,103516016000,103516020000,103516050000,103516060000,103516070000,103523000000,103524000000,
---PROFILEDATA---`
const modern = `Window: com.example.reader/com.example.reader.Detail
---PROFILEDATA---
Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,InputEventId,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,FrameDeadline,FrameInterval,FrameStartTime,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,GpuCompleted,SwapBuffersCompleted,DisplayPresentTime,CommandSubmissionCompleted,
0,2453,103532000000,103532000000,0,103532010000,103532015000,103532016000,103532020000,103548666667,16666667,103532000000,103532050000,103532060000,103532070000,103611000000,103612000000,1200,5300,103612000000,103612000000,0,103611700000,
---PROFILEDATA---`
const dump = (...parts) => ['Applications Graphics Acceleration Info:', clock, '', ...parts].join('\r\n')
const table = (...rows) => [marker, 'Flags,IntendedVsync,FrameCompleted', ...rows, marker].join('\n')
const read = (...parts) => parseFrameStats(dump(header, ...parts), target)

test('reads named columns across window tables, ignores nonzero flags and keeps device nanoseconds', () => {
  assert.deepEqual(read('Stats since: 90735008605ns', legacy, modern), {
    state: 'ok', uptime: 103540, rows: [
      { start: '103500000000', end: '103508000000' },
      { start: '103532000000', end: '103612000000' },
    ],
  })
  const raw = dump(header, table('0,9007199254740993,9007199254740994'))
    .replace(clock, '   Uptime:  9007199255    Realtime: 9050100200   ')
  assert.deepEqual(parseFrameStats(raw, target), {
    state: 'ok', uptime: 9007199255, rows: [{ start: '9007199254740993', end: '9007199254740994' }],
  })
})

test('isolates the exact selected PID and process name, even when a second user has the same app', () => {
  const other = header.replace('1628', '16280')
  const worker = header.replace('reader', 'reader:worker')
  const raw = dump(other, modern, header, legacy, header.replace('1628', '4025'), modern)
  assert.deepEqual(parseFrameStats(raw, target), read(legacy))
  for (const content of [dump(other, legacy), dump(worker, legacy), dump(header, legacy, header, legacy),
    dump(header, legacy, worker, modern), dump(legacy), dump(header, legacy, '** Graphics info for pid ? **', modern),
    dump(header, legacy, 'Graphics info for pid 2150 [com.example.reader]', modern)]) {
    assert.deepEqual(parseFrameStats(content, target), { state: 'unlinked' })
  }
  assert.equal(parseFrameStats(dump(header, other, modern), target).state, 'unavailable')
  assert.equal(parseFrameStats(dump(header, legacy.slice(0, -marker.length), other, marker), target).state, 'unavailable')
})

test('an empty but supported table is distinct from a missing or broken dump', () => {
  assert.deepEqual(read(table()), { state: 'ok', uptime: 103540, rows: [] })
  for (const content of ['', marker, marker + '\n' + marker, legacy.slice(0, -marker.length),
    legacy.replace('FrameCompleted', 'Other'), legacy.replace('Vsync,Oldest', 'Flags,Oldest'), legacy.replace('DrawStart', ''),
    table('0,10'), table('0,10,11,12'), table('0,10,1e5'), table('0,10,NaN'),
    legacy + '\n' + marker, modern.replace(',2453,', ',oops,')]) {
    assert.deepEqual(read(content), { state: 'unavailable' })
  }
  for (const value of ['', 'Uptime: 0', 'Uptime: NaN', 'Uptime: 1.5', 'Uptime: 999999999999999999', clock + '\n' + clock]) {
    assert.deepEqual(parseFrameStats(dump(header, legacy).replace(clock, value), target), { state: 'unavailable' })
  }
})

test('invalid, unfinished and future frames never count as a valid static sample', () => {
  const invalid = ['1,10,11', '0,-10,11', '0,0,11', '0,11,11', '0,12,11', '0,10,0',
    '0,10,9223372036854775807', '0,10,18446744073709551615', '0,10,108540000001']
  assert.deepEqual(read(table(...invalid)), { state: 'unavailable' })
  assert.deepEqual(read(table(...invalid, '0,100000000000,100010000000')), {
    state: 'ok', uptime: 103540, rows: [{ start: '100000000000', end: '100010000000' }],
  })
})

test('explicit permission failures override any partial output', () => {
  for (const text of ['Permission Denial: cannot dump gfxinfo', 'permission denied', 'java.lang.SecurityException: denied']) {
    assert.deepEqual(parseFrameStats(text, target), { state: 'denied' })
    assert.deepEqual(read(legacy, text), { state: 'denied' })
  }
})
