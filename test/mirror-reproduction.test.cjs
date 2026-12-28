// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { initialRows, mirrorScript, reviewRows } = load('src/renderer/components/mirrorReproduction.ts')
const issue = '82ee820e-b73b-4592-a14c-88315cb3b1df'

test('selected summaries keep original numbering and no input, device or timing data', () => {
  const history = {
    token: 'private-token', platform: 'android', key: 'private-device', steps: [
      { kind: 'home' }, { kind: 'power' }, { kind: 'tap', geometry: [20.1, 100], ms: 540 },
      { kind: 'input', text: 'private-value' }, { kind: 'keys', keyCode: 66 },
      { kind: 'swipe', geometry: [50, 99.9, 80, 0], ms: 770 },
      { kind: 'scroll', geometry: [-1, .5] }, { kind: 'back' },
    ],
  }
  const indices = [1, 3, 4, 5, 6, 7, 8]
  const rows = initialRows(history, indices)
  const build = () => mirrorScript(history, indices, issue, rows)
  assert.equal(build(), undefined)
  assert.deepEqual(reviewRows(history, rows).map(step => step?.action),
    ['home', undefined, 'type', undefined, undefined, undefined, 'back'])
  rows[1].values = { orientation: 'portrait', x: '0' }
  rows[3].values = { key: 'enter' }
  rows[4].values = { orientation: 'landscape' }
  rows[5].values = { x: '0', y: '0.75', orientation: 'portrait' }
  assert.equal(build(), undefined, 'event intervals do not yield swipe duration')
  rows[4].values.durationMs = '320'
  rows.splice(4, 0, { kind: 'pause', values: { ms: '150' } }, { kind: 'input', values: { text: 'private' } })
  assert.deepEqual(build(), {
    version: 1, reproduction: { issueId: issue, platform: 'android', total: 8, indices, uncertain: true },
    steps: [
      { action: 'home' }, { action: 'tap', x: .201, y: 1, orientation: 'portrait' },
      { action: 'type', variable: 'input1' }, { action: 'key', key: 'enter' },
      { action: 'pause', ms: 150 }, { action: 'type', variable: 'input2' },
      { action: 'swipe', x: .5, y: .999, toX: .8, toY: 0, orientation: 'landscape', durationMs: 320 },
      { action: 'scroll', dx: -1, dy: .5, x: 0, y: .75, orientation: 'portrait' }, { action: 'back' },
    ],
  })
  rows.pop()
  assert.equal(build(), undefined, 'never drop a selected action')
})

test('incomplete gestures, keys and non-workflow buttons block the whole draft until addressed', () => {
  const values = { orientation: 'portrait', durationMs: '300' }
  function build(kind, geometry, fields = values) {
    const history = { steps: [{ kind, geometry }] }
    return mirrorScript(history, [1], issue, [{ source: 1, kind, values: fields }])
  }
  for (const kind of ['power', 'volumeUp', 'volumeDown', 'keys', 'tap', 'swipe', 'scroll']) {
    assert.equal(build(kind), undefined, kind)
  }
  for (const geometry of [[NaN, 0], [-.1, 0], [50], [0, 101], [1, 2, 3]]) {
    assert.equal(build('tap', geometry), undefined)
  }
  for (const durationMs of ['0', '10001', '3.5', '']) {
    assert.equal(build('swipe', [20, 40, 30, 50], { ...values, durationMs }), undefined)
  }
  assert.equal(build('swipe', [10, 10, 10, 10]), undefined)
  assert.equal(build('gesture', [10, 10]), undefined)
  assert.equal(build('gesture', [10, 10], { orientation: 'portrait', gesture: 'hold' }), undefined)
  assert.deepEqual(build('gesture', [10, 10], { ...values, gesture: 'hold' }).steps,
    [{ action: 'swipe', x: .1, y: .1, toX: .1, toY: .1, durationMs: 300, orientation: 'portrait' }])
  assert.deepEqual(build('gesture', [10, 10], { ...values, gesture: 'tap' }).steps,
    [{ action: 'tap', x: .1, y: .1, orientation: 'portrait' }])
  assert.equal(build('keys', undefined, { key: 'unknown' }), undefined)
  assert.equal(build('scroll', [1, 0], { ...values, x: '', y: '0' }), undefined)
  assert.equal(build('scroll', [0, 0], { ...values, x: '0', y: '0' }), undefined)
  const filled = build('swipe', undefined, { ...values, x: '.1', y: '0', toX: '0', toY: '.25' })
  assert.equal(filled.reproduction.platform, 'unknown')
  assert.deepEqual(filled.steps, [{ action: 'swipe', orientation: 'portrait',
    durationMs: 300, x: .1, y: 0, toX: 0, toY: .25 }])
})

test('changing selection or a correction invalidates preview and delayed clipboard fallback', async t => {
  const { setup, load: renderer, React } = require('./helpers/workspace-renderer.cjs')
  const root = setup()(document.body.appendChild(document.createElement('div')))
  t.after(() => window.close())
  const Draft = renderer('src/renderer/components/MirrorDraft.tsx', { 'common/util': { t: key => key } }).default
  const history = { token: 'private', truncated: true, steps: [
    { kind: 'tap', ms: 0, geometry: [25, 50] }, { kind: 'input', ms: 240 }, { kind: 'power', ms: 255 },
  ] }
  const writes = [], fallback = []
  const pending = Promise.withResolvers()
  Object.defineProperty(window.navigator, 'clipboard', { value: {
    writeText(text) { writes.push(text); return pending.promise },
  } })
  document.execCommand = command => { fallback.push(command); return true }
  const render = count => React.act(async () => root.render(React.createElement(Draft, {
    history, steps: history.steps.slice(0, count),
  })))
  const find = selector => document.querySelector(selector)
  const click = selector => React.act(async () => find(selector).click())
  const change = (selector, value) => React.act(async () => {
    const field = find(selector)
    field.value = value
    field.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await render(0)
  assert.equal(find('details'), null)
  await render(3)
  await React.act(async () => {
    const details = find('details')
    details.open = true
    details.dispatchEvent(new window.Event('toggle'))
  })
  assert.match(document.body.textContent, /mirrorDraftTruncated/)
  assert.match(document.body.textContent, /mirrorDraftUnsupported/)
  await change('[data-orientation]', 'portrait')
  assert.ok(find('[data-confirm-draft]').disabled)
  await render(2)
  assert.equal(find('[data-orientation]').value, '')
  assert.ok(find('[data-preview-draft]').disabled)
  await change('[data-orientation]', 'landscape')
  await click('[data-confirm-draft]')
  assert.equal(find('[data-copy-draft]'), null)
  await click('[data-preview-draft]')
  assert.deepEqual(writes, [])
  const json = find('[data-draft-json]').textContent
  assert.deepEqual(JSON.parse(json).reproduction.indices, [1, 2])
  assert.doesNotMatch(json, /private|power/)
  await click('[data-copy-draft]')
  assert.deepEqual(writes, [json])
  await change('[data-orientation]', 'portrait')
  assert.equal(find('[data-copy-draft]'), null)
  assert.ok(find('[data-preview-draft]').disabled)
  await React.act(async () => pending.reject(Error('late')))
  assert.deepEqual(fallback, [])
  await click('[data-confirm-draft]')
  await click('[data-preview-draft]')
  await render(1)
  assert.equal(find('[data-draft-json]'), null)
  await render(0)
  assert.equal(find('details'), null)
  await React.act(async () => root.unmount())
})
