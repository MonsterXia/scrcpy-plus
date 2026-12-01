const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-ios.cjs')
const { releaseOccupant } = load('src/main/lib/ios-provisioning/occupied.ts')
const signal = new AbortController().signal
const expected = { runnerId: 'runner-001', sessionId: 'session-1' }
const status = { sessionId: expected.sessionId, value: {
  ready: true, scrcpyPlusBundleId: 'bundle', scrcpyPlusProtocolVersion: 1, scrcpyPlusRunnerId: expected.runnerId,
} }
function fixture(replies, failDelete = false, stalled = false) {
  const deletes = []
  const client = { request: async (method, route) => {
    if (method === 'GET' && route === '/session/session-1/wda/screen') {
      if (stalled) throw Error('timeout')
      return {value:{screenSize:{width:390,height:844}}}
    }
    if (method === 'GET') { assert.equal(route, '/status'); return replies.shift() }
    assert.equal(method, 'DELETE')
    deletes.push(route)
    if (failDelete) throw Error('lost response')
  } }
  return { deletes, release: () => releaseOccupant(client, 'bundle', expected, signal) }
}
test('changed session, Runner or bundle cannot be released by a previous confirmation', async () => {
  for (const changed of [
    { ...status, sessionId: 'another-session' }, { ...status, value: { ...status.value, scrcpyPlusRunnerId: 'runner-002' } },
    { ...status, value: { ...status.value, scrcpyPlusBundleId: 'other' } }, { ...status, sessionId: '../session' },
  ]) {
    const f = fixture([changed])
    await assert.rejects(f.release())
    assert.deepEqual(f.deletes, [])
  }
})
test('release reconciles a lost reply and never retries a deletion', async () => {
  const idle = { ...status, sessionId: null }
  const gone = fixture([idle])
  await gone.release()
  assert.deepEqual(gone.deletes, [])
  for (const after of [idle, status, { ...status, sessionId: 'another-session' }]) {
    const f = fixture([status, after], true)
    if (!after.sessionId) await f.release()
    else await assert.rejects(f.release(), /session-changed|release-failed/)
    assert.deepEqual(f.deletes, ['/session/session-1'])
  }
})

test('a hung command queue keeps its identity for guarded repair even if standalone DELETE would succeed', async () => {
  for (const after of [status, {...status, sessionId:'replacement'}, {...status, sessionId:null}]) {
    const f=fixture([status, after], false, true)
    if (after === status) await assert.rejects(f.release(), /release-failed/)
    else if (after.sessionId) await assert.rejects(f.release(), /session-changed/)
    else await f.release()
    assert.deepEqual(f.deletes, [])
  }
})
