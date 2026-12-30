// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const base = 'src/renderer/main/components/'
const util = { t: (key, values = {}) => key + Object.values(values).join('/') }

test('current results project step numbers without scripts, identifiers, images or unchecked passes', () => {
  const { summarizeRun } = load(base + 'quality/runSummary.ts', { 'common/util': util })
  const steps = [{ action: 'assert_text', text: 'PRIVATE' }]
  function summarize(codes, action = 'assert_text') {
    const results = codes.map(code => ({
      passed: !code, device: 'PRIVATE', platform: 'android',
      steps: [{ index: 1, action, ok: !code, code, error: 'PRIVATE' }],
    }))
    const report = { passed: !codes.some(Boolean), results, elapsedMs: 94, images: ['PRIVATE'] }
    return JSON.parse(JSON.stringify(summarizeRun(report, action === 'wait' ? [{ action }] : steps, 8, false)))
  }
  assert.deepEqual(summarize(['ASSERTION_FAILED', 'ASSERTION_FAILED']), {
    state: 'failed', failures: [1], elapsedMs: 94, samples: 8, editing: false,
  })
  assert.equal(summarize(['CANCELLED']).state, 'cancelled')
  assert.deepEqual(summarize(['CANCELLED']).failures, [])
  assert.equal(summarize(['OUTCOME_UNKNOWN']).state, 'incomplete')
  assert.equal(summarize([null], 'wait').state, 'executed')
  assert.equal(summarize([null]).state, 'passed')
})

async function fixture(t, main, run) {
  const store = observable({ ready: true, panel: 'quality', overviewTarget: null, toolDevice: null,
    overviewTargetIsFallback: false, discoveryErrors: [], selectPanel(page) { this.panel = page } })
  const Quality = load(base + 'quality/Quality.tsx', {
    '../../store': store, 'common/util': util, 'share/renderer/lib/util': {},
  }, { main }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const shortcuts = []
  await act(async () => root.render(React.createElement(Quality, { run, onShortcut: s => shortcuts.push(s.destination) })))
  return { host, store, shortcuts, find: s => host.querySelector(s) }
}

test('offline results distinguish retained failures, unavailable exports and released samples without opening a report', async t => {
  const calls = []
  const { summarize } = load(base + 'process/performanceSummary.ts')
  const entry = summarize({ id: 'a', version: '1', model: 'PRIVATE', scenario: 'sync', bundle: 'app', process: 'app' },
    [{ time: 60, state: 'baseline', memory: 5 }])
  const { find, store, host, shortcuts } = await fixture(t, {
    async phoneWorkflow({ command }) {
      calls.push(command)
      if (command === 'history') return { history: { limit: 0, entries: [
        { failed: 1, failures: [2], version: 'PRIVATE' }, { failed: 0, failures: [] },
      ] } }
      return { visuals: [{ script: 'PRIVATE', revision: 'PRIVATE', regions: [], total: 10, changed: 1, threshold: '0' }] }
    },
    async getMainStore(key) { calls.push(key); return [entry] },
    async getQualityExports() { calls.push('exports'); return [{ source: 'mirror', at: 1, available: false }] },
  }, { state: 'failed', failures: [3], samples: 7, elapsedMs: 99, editing: true })
  assert.deepEqual(calls, ['history', 'visual-list', 'performanceSummaries', 'exports'])
  assert.ok(find('[data-quality-history=off]'))
  assert.match(find('[data-quality-failures]').textContent, /qualityHistory2\/1/)
  assert.deepEqual([...host.querySelectorAll('[data-quality-steps]')].map(el => el.textContent), [
    'historyFailureSteps3', 'historyFailureSteps2',
  ])
  assert.match(host.textContent, /qualityVisual1\/1\/0/)
  assert.match(host.textContent, /qualitySummaries1/)
  assert.match(host.textContent, /qualitySamples7/)
  assert.match(host.textContent, /qualityMoved/)
  assert.doesNotMatch(host.textContent, /PRIVATE/)
  assert.equal(find('[data-quality-open=logs]').disabled, true)
  await act(async () => find('[data-quality=exports] li button').click())
  assert.equal(store.panel, 'devices')
  assert.deepEqual(shortcuts, ['mirror'])
  assert.equal(calls.length, 4)
})

test('a failed read leaves the other tools available and a fallback cannot jump to logs', async t => {
  const { find, store, host } = await fixture(t, {
    async phoneWorkflow({ command }) {
      if (command === 'history') return { history: { limit: 20, entries: [] } }
      throw Error('PRIVATE')
    },
    async getMainStore() { return [{ invalid: true }] },
    async getQualityExports() { return [] },
  })
  assert.ok(find('[data-quality-history=empty]'))
  assert.ok(find('[data-quality=visual] [role=alert]'))
  assert.ok(find('[data-quality=performance] [role=alert]'))
  assert.doesNotMatch(host.textContent, /PRIVATE/)
  const device = { key: 'android:a', platform: 'android', androidAttachment: 1, state: 'ready' }
  const logs = find('[data-quality-open=logs]')
  await act(async () => runInAction(() => {
    store.overviewTarget = store.toolDevice = device
    store.overviewTargetIsFallback = true
  }))
  assert.ok(logs.disabled)
  await act(async () => runInAction(() => { store.overviewTargetIsFallback = false }))
  assert.equal(logs.disabled, false)
  await act(async () => logs.click())
  assert.equal(store.panel, 'hilog')
})
