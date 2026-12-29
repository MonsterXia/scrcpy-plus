// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { scriptVersion } = load('src/main/automation/workflowHistory.ts')

const inspect = { command: 'regression-library' }
const first = { version: 1, steps: [{ action: 'assert_app', name: 'org.private' }] }
const second = { version: 1, steps: [{ action: 'assert_app', name: 'org.revised' }] }
const third = { version: 1, steps: [{ action: 'pause', ms: 50 }] }
const never = { version: 1, steps: [{ action: 'pause', ms: 200 }] }
const item = { name: 'Private script', script: first }
const replace = (script, name = item.name, folder = '') => ({ command: 'save', replace: true, script, name, folder })
const failure = {
  id: 1, version: scriptVersion(first), assertions: true, steps: 1, startedAt: 500, elapsedMs: 12,
  verified: 0, executed: 0, failed: 1, failures: [1], cancelled: 0, unrun: 0, skipped: 0,
}
const retry = { ...failure, id: 2, retryOf: 1, startedAt: 800, verified: 1, failed: 0, failures: [] }
const original = { limit: 20, entries: [failure, retry] }

function profile(saved = [item], history = original) {
  const state = { scripts: structuredClone(saved), history: structuredClone(history), writes: [], calls: [] }
  const store = {
    getForUpdate(key) {
      if (state.badRead === key) throw Error('private path')
      return structuredClone(state[key])
    },
    set(key, value) {
      if (state.badWrite === key) throw Error('private path')
      state.writes.push(key)
      state[key] = structuredClone(value)
    },
  }
  function open(withHistory = true) {
    const desktop = new DesktopWorkflow({
      store, historyStore: withHistory ? store : undefined,
      ready() { state.calls.push('ready') },
      call(op) { state.calls.push(op) },
    })
    return request => desktop.handle(request)
  }
  return { state, handle: open(), open }
}

test('regression snapshot matches content after moving and renaming without changing an old run or invoking a device', async () => {
  const unused = { name: 'No runs', script: never }
  const { handle, state, open } = profile([item, unused])
  const version = scriptVersion(first)
  const { folders } = await handle({ command: 'new-folder', parent: '', name: 'Private folder' })
  const destination = folders[0].id
  const moved = await handle({ command: 'edit-script', name: item.name, folder: '', newName: '改名', destination })
  const writes = state.writes.slice()
  const current = await open()(inspect)
  assert.deepEqual(current, { ...moved, versions: [version, scriptVersion(never)], history: original })
  assert.ok(current.history.entries.every(row => row.version === current.versions[0]))
  assert.deepEqual(state.writes, writes)
  assert.deepEqual(state.calls, [])
  for (const fields of [{ history: original }, { versions: [version] }, { script: first }, { folder: '' },
    { successor: scriptVersion(second) }, { summary: 'private' }, { devices: ['android:private'] }])
    assert.deepEqual(await handle({ ...inspect, ...fields }), { error: 'INVALID_ARGUMENT' })
  assert.deepEqual(state.writes, writes)
  assert.deepEqual(state.calls, [])
})

test('successive committed overwrites retain original failures, retries and only the new digest across restarts', async () => {
  const { handle, state, open } = profile()
  const { folders } = await handle({ command: 'new-folder', parent: '', name: 'Private' })
  const destination = folders[0].id
  await handle({ command: 'edit-script', name: item.name, folder: '', newName: 'Changed', destination })
  await handle(replace({ steps: [{ name: 'org.private', action: 'assert_app' }], version: 1 }, 'Changed', destination))
  assert.deepEqual(state.history, original)
  assert.ok(!state.writes.includes('history'))
  for (const script of [second, third]) {
    const result = await open()(replace(script, 'Changed', destination))
    assert.deepEqual(result.saved, [{ name: 'Changed', folder: destination, script }])
    const current = await open()(inspect)
    assert.deepEqual(current.versions, [scriptVersion(script)])
    assert.deepEqual(current.history.entries, original.entries.map(entry => ({ ...entry, successor: scriptVersion(script) })))
    assert.doesNotMatch(JSON.stringify(state.history), /private|Changed|org\.|assert_app|folder|pause/i)
    assert.deepEqual(state.writes.slice(-2), ['scripts', 'history'])
  }
  await handle(replace(first, 'Changed', destination))
  assert.deepEqual(state.history, original)
  await handle(replace(second, 'Changed', destination))
  await handle({ command: 'clear-history' })
  assert.deepEqual((await handle(inspect)).history, { limit: 20, entries: [] })
  assert.deepEqual(state.calls, [])
})

test('neither duplicate content nor a new script at an old name can claim an overwrite', async () => {
  for (const script of [first, second]) {
    const { handle, state } = profile([item, { name: 'Copy', script }])
    await handle(replace(second))
    assert.deepEqual(state.history, original)
  }
  const { handle, state } = profile()
  await handle({ command: 'delete', name: item.name })
  await handle(replace(second))
  assert.deepEqual(state.history, original)
  assert.ok(!state.writes.includes('history'))
  await handle(replace(first))
  await handle(replace(third))
  assert.equal(state.history.entries[0].successor, scriptVersion(third))
  await handle({ command: 'delete', name: item.name })
  await handle(replace(third))
  assert.deepEqual(state.history, original)
})

test('creating a duplicate leaves history intact and deleting either copy drops an ambiguous successor', async () => {
  const { handle, state } = profile()
  await handle(replace(second))
  assert.equal(state.history.entries[0].successor, scriptVersion(second))
  await handle({ command: 'save', name: 'Copy', script: second })
  assert.equal(state.writes.at(-1), 'scripts')
  await handle({ command: 'delete', name: item.name })
  assert.deepEqual(state.history, original)
})

test('disabled history stays private and unchanged, absent or damaged history still permits manual selection', async () => {
  const { handle, state, open } = profile()
  await handle({ command: 'set-history-limit', limit: 0 })
  const snapshot = { saved: [item], versions: [scriptVersion(first)], folders: [] }
  assert.deepEqual(await handle(inspect), { ...snapshot, history: { limit: 0, entries: [] } })
  assert.deepEqual(await open(false)(inspect), snapshot)
  state.badRead = 'history'
  assert.deepEqual(await handle(inspect), snapshot)
  state.badRead = undefined
  await handle(replace(second))
  assert.deepEqual(state.history, { ...original, limit: 0 })
  assert.deepEqual(state.writes, ['history', 'scripts'])
  for (const successor of ['private', {}, scriptVersion(first)]) {
    state.history = { limit: 20, entries: [{ ...failure, successor }] }
    const result = await handle(inspect)
    assert.deepEqual(result.saved, [{ ...item, script: second }])
    assert.equal(result.history, undefined)
  }
  assert.deepEqual(state.calls, [])
})

test('library failures never create suggestions and optional history failures do not invalidate committed saves', async () => {
  const { handle, state } = profile()
  assert.deepEqual(await handle({ ...replace(second), replace: false }), { error: 'BUSY' })
  assert.deepEqual(await handle({ ...replace(second), successor: scriptVersion(second) }), { error: 'INVALID_ARGUMENT' })
  state.badWrite = 'scripts'
  assert.deepEqual(await handle(replace(second)), { error: 'INTERNAL' })
  assert.deepEqual(state.writes, [])
  state.badWrite = 'history'
  assert.deepEqual((await handle(replace(second))).saved, [{ ...item, script: second }])
  assert.deepEqual(state.writes, ['scripts'])
  assert.deepEqual(state.history, original)
  assert.deepEqual(state.calls, [])
})
