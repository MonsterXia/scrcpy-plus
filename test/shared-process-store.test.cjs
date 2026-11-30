// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load } = require('./helpers/workspace-renderer.cjs')

setup()

function loadStore(getProcessData, timers = {}) {
  return load('src/share/renderer/process/store.ts', {
    '../store/BaseStore': class {},
  }, { main: { getProcessData }, ...timers }).default
}

test('a synchronous IPC error releases the pending poll and a retry reads new data', async () => {
  const timers = new Set()
  let attempts = 0
  const store = loadStore(() => {
    attempts++
    if (attempts === 1) throw new Error('IPC closed')
    return Promise.resolve([{ pid: 1, type: 'Tab', name: 'New' }])
  }, {
    setTimeout(callback) {
      timers.add(callback)
      return callback
    },
    clearTimeout: callback => timers.delete(callback),
  })

  const stop = store.start()
  try {
    await new Promise(setImmediate)
    assert.equal(store.error, true)
    await store.refresh()
    assert.equal(store.processes[0].name, 'New')
  } finally {
    stop()
  }
  assert.equal(timers.size, 0)
})

test('temporary read failure keeps the last successful snapshot until a retry replaces it', async () => {
  const rows = [{ pid: 51, name: 'One', type: 'Tab', cpu: 2.334, memory: 2048 }]
  let mode = 'initial'
  const store = loadStore(async () => {
    if (mode === 'failure') throw new Error('temporary')
    return mode === 'initial' ? rows : []
  })

  const stop = store.start()
  try {
    await store.refresh()
    mode = 'failure'
    await store.refresh()
    assert.equal(store.error, true)
    assert.deepEqual(Array.from(store.processes, row => row.pid), [51])

    mode = 'recovered'
    await store.refresh()
    assert.equal(store.error, false)
    assert.equal(store.processes.length, 0)
  } finally {
    stop()
  }
})

test('filters match rounded CPU and human-readable memory shown in both rows', async () => {
  const rows = [
    { pid: 51, name: 'One', type: 'Tab', cpu: 2.334, memory: 2048 },
    { pid: 52, name: 'Two', type: 'Utility', cpu: 9.87654, memory: 768 },
  ]
  const store = loadStore(async () => rows)
  const stop = store.start()
  try {
    await store.refresh()
    const queries = [
      ['2.3', 51],
      ['2MB', 51],
      ['2m', 51],
      ['9.9', 52],
      ['768kB', 52],
    ]
    for (const [query, expectedPid] of queries) {
      store.setFilter(query)
      assert.deepEqual(Array.from(store.visible, row => row.pid), [expectedPid], query)
    }
  } finally {
    stop()
  }
})
