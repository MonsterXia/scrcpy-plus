// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const util = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
const { variableTarget, workflowIdentity } = require('./helpers/load-automation.cjs')('src/common/automation/workflowRetry.ts')
const createRoot = setup()
const device = {
  platform: 'android', key: 'android:first', connectionId: 'first', name: 'Phone A', transport: 'usb',
  state: 'ready', androidAttachment: 3, connectionGeneration: 2,
}
const url = 'notes://reader/open'
const link = { action: 'open_link', platform: 'android', app: 'reader', url, marker: 'Ready' }
const project = { apps: { reader: { android: 'org.example.reader', ios: 'org.example.ios' } } }
const script = { version: 1, project, steps: [link] }
const pause = { action: 'pause', ms: 10 }
const datasetId = crypto.randomUUID()

async function mount(t, suite = false, extra = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await React.act(async () => root.unmount()); host.remove() })
  const calls = []
  const main = {
    getMainStore: async () => [],
    async phoneWorkflow(request) {
      if (request.command === 'environment-suite') {
        const item = { name: 'Reader', version: 'abc', folder: '' }
        const scenarios = [{ item, candidates: [], effectiveVersion: 'abc',
          script: { ...script, steps: [{ ...link, url: url + '?item={item}' }] } }]
        return { environmentSuite: { cases: scenarios, suite: { id: 'suite', name: 'Reader', items: [item] },
          choices: [] } }
      }
      if (request.command === 'environment-list') return { environments: [], datasets: [
        { id: datasetId, name: 'Saved', sensitive: [], rows: [{ name: 'First', values: { item: 'ordinary' } }] },
      ] }
      if (request.command === 'suite-list') {
        const items = ['Link', 'Pause'].map((name, i) => ({ name, version: String(i), folder: '' }))
        return { folders: [], suites: [{ id: 'suite', name: 'Links', items }], versions: ['0', '1'],
          saved: items.map((item, i) => ({ ...item, script: i ? { version: 1, steps: [pause] } : script })) }
      }
      if (request.command !== 'run') throw Error('Unexpected IPC ' + request.command)
      calls.push(structuredClone(request))
      const failed = !suite
      const step = { index: 1, action: request.script.steps[0].action, elapsedMs: 1, ok: !failed,
        ...(failed && { outcome: 'not-started', code: 'BUSY' }),
        ...(request.script.steps[0].action === 'open_link' && {
          link: failed ? { receipt: 'unsent', state: 'unavailable' } : { receipt: 'accepted', state: 'matched' },
        }),
      }
      return { runInfo: { id: calls.length, eligible: [{ device: device.key, identity: workflowIdentity([device], device.key) }] },
        report: { total: 1, elapsedMs: 1, passed: !failed, results: [
          { device: device.key, platform: 'android', passed: !failed, elapsedMs: 1, steps: [step] },
        ] } }
    },
  }
  const component = suite ? 'WorkflowSuiteDialog' : 'AutomationPanel'
  const view = load('src/renderer/main/components/devices/' + component + '.tsx', { 'common/util': util },
    { main, getComputedStyle, crypto, AbortController })
  const keys = [device.key]
  const render = (target = device) => React.act(async () => root.render(React.createElement(view.default ?? view.WorkflowSuiteDialog, {
    active: true, targets: [target], initial: keys, sessions: [], setBusy() {},
    devices: keys, name: () => device.name, setRunning() {}, parallelism: 1, requireAssertions: false,
    ...extra,
  })))
  const find = selector => host.querySelector(selector)
  const click = selector => React.act(async () => find(selector).click())
  const action = name => click('[data-action="' + name + '"]')
  const fill = (key, value) => React.act(async () => {
    const el = find(key.startsWith('[') ? key : '[data-flow="' + key + '"]')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
  const apply = async value => {
    await action('flow-json')
    await fill('json', JSON.stringify(value))
    await action('flow-apply')
  }
  await render()
  return { apply, fill, action, click, render, calls, find }
}

test('editing enforces template-only parameters, mapped app IDs and platform ordering', async t => {
  const { apply, action, fill, find, click, calls } = await mount(t)
  await apply({ ...script, steps: [pause] })
  await action('flow-project')
  await action('flow-project-links')
  for (const platform of ['android', 'ios']) {
    await fill('link-' + platform + '-app', 'reader')
    await fill('link-' + platform + '-url', url)
    await fill('link-' + platform + '-marker', 'Ready')
  }
  await fill('link-android-url', url + '?item=literal')
  await action('flow-links-apply')
  assert.equal(find('form [role="alert"]').textContent, util.t('flowLinkInvalid'))
  const many = Array.from({ length: 101 }, (_, i) => 'name' + i + '={value' + i + '}').join('&')
  await fill('link-android-url', url + '?' + many)
  await action('flow-links-apply')
  assert.equal(find('form [role="alert"]')?.textContent, util.t('flowLinkVariableLimit'))
  await fill('link-android-url', url + '?item={item}')
  await action('flow-links-apply')
  assert.ok(find('[data-step="open_link"] + [data-step="open_link"] + [data-step="pause"]'))
  assert.ok(find('[data-step="pause"] button').disabled)
  await action('flow-edit-link')
  await fill('link-android-marker', 'Updated')
  await action('flow-links-apply')
  await click('[data-step="open_link"] + [data-step="open_link"] button:last-child')
  assert.equal(find('[data-variable="item"]').type, 'password')
  await action('flow-rows')
  assert.equal(find('[data-row-variable="item"]').type, 'password')
  assert.equal(find('[data-action="flow-preview-values"]'), null)
  await action('flow-json')
  assert.deepEqual(JSON.parse(find('[data-flow="json"]').value).steps,
    [{ ...link, marker: 'Updated', url: url + '?item={item}' }, pause])
  await fill('json', JSON.stringify({ ...script, steps: [pause, link] }))
  await action('flow-apply')
  assert.equal(find('[role="alert"]').textContent, util.t('flowBadJson'))
  assert.deepEqual(calls, [])
})

test('missing platform links block runs and datasets cannot supply query values', async t => {
  const { apply, action, fill, find, calls } = await mount(t)
  await apply({ ...script, steps: [{ ...link, platform: 'ios' }, pause] })
  assert.ok(find('[data-action="flow-run"]').disabled)
  assert.equal(find('[data-flow="project-missing"]').textContent,
    util.t('flowLinkMissing', { device: device.name + ' · Android' }))
  await apply({ ...script, steps: [{ ...link, url: url + '?item={item}' }] })
  await action('flow-environments')
  await fill('environment-name', 'Test')
  await fill('environment-dataset', datasetId)
  assert.ok(find('[data-flow="dataset-mismatch"]'))
  await action('environment-preview')
  assert.equal(find('[data-flow="environment-diff"]'), null)
  assert.ok(find('[role="dialog"]').textContent.includes(util.t('environmentDatasetInvalid')))
  await fill('environment-dataset', 'new')
  const sensitive = find('[data-dataset-sensitive="item"]')
  assert.ok(sensitive.checked && sensitive.disabled)
  assert.equal(find('[data-dataset-value="item"]'), null)
  assert.deepEqual(calls, [])
})

test('even links without variables require connection-bound approval on run and retry', async t => {
  const { apply, render, action, find, click, calls } = await mount(t)
  await apply(script)
  assert.equal(find('[data-flow="capture"], [data-flow="checkpoint"], [data-flow="logs"]'), null)
  await action('flow-run')
  assert.ok(find('[data-link-risk]').textContent.includes('org.example.reader'))
  assert.ok(!find('[data-link-risk]').textContent.includes('Android · Android'))
  await render({ ...device, androidAttachment: 4 })
  await render()
  assert.equal(find('[data-link-risk]'), null)
  await action('flow-run')
  await action('flow-risk-cancel')
  assert.deepEqual(calls, [])
  await action('flow-run')
  await action('flow-risk-run')
  const result = find('[data-link-receipt="unsent"][data-link-state="unavailable"]').textContent
  assert.ok(result.includes(util.t('appLinkUnsent')) && result.includes(util.t('appLinkUnavailable')))
  await click('[data-retry-device]')
  await click('[data-flow="confirm-retry"]')
  await action('flow-retry')
  assert.equal(calls.length, 1)
  await action('flow-risk-run')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].retryOf, 1)
  for (const call of calls) {
    assert.equal(call.linkConfirmed, true)
    assert.deepEqual(call.variableTargets, [variableTarget([device], device.key)])
    for (const key of ['captureFailures', 'checkpoint', 'checkpoints', 'pageMap']) assert.ok(!Object.hasOwn(call, key))
  }
})

test('confirmation identifies a variable shared by a link and text entry without showing its value', async t => {
  const { apply, fill, find, action, calls } = await mount(t)
  await apply({ ...script, steps: [{ ...link, url: url + '?item={item}' }, { action: 'type', variable: 'item' }] })
  await fill('[data-variable="item"]', 'synthetic-shared-value')
  await action('flow-run')
  const dialog = find('[role="dialog"]')
  assert.ok(dialog.textContent.includes(util.t('flowLinkShared', { names: 'item' })))
  assert.ok(!dialog.textContent.includes('synthetic-shared-value'))
  await action('flow-risk-cancel')
  assert.deepEqual(calls, [])
})

test('environment suite never fills a link parameter from a saved plain column', async t => {
  const { find, calls } = await mount(t, true, {
    environment: { name: 'Reader environment' },
    preset: { members: [{ key: device.key, identity: variableTarget([device], device.key) }],
      dataset: { id: datasetId, name: 'Plain', sensitive: [], rows: [{ name: 'First', values: { item: 'saved' } }] } },
  })
  assert.ok(!find('[data-row-variable="item"]'))
  assert.equal(find('[data-variable="item"]').value, '')
  assert.equal(find('[data-variable="item"]').type, 'password')
  assert.equal(find('[data-action="suite-preview"]').disabled, true)
  assert.deepEqual(calls, [])
})

test('suite review confirms only selected scripts with links and displays both outcomes', async t => {
  const { fill, action, find, calls } = await mount(t, true)
  await fill('suite', 'suite')
  await action('suite-prepare')
  await action('suite-preview')
  await action('suite-run')
  assert.ok(find('[data-link-risk]').textContent.includes('org.example.reader'))
  await action('flow-risk-cancel')
  assert.deepEqual(calls, [])
  await action('suite-run')
  await action('flow-risk-run')
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].variableTargets, [variableTarget([device], device.key)])
  assert.equal(calls[0].linkConfirmed, true)
  assert.ok(!Object.hasOwn(calls[1], 'linkConfirmed'))
  const result = find('[data-flow="suite-results"]').textContent
  assert.ok(result.includes(util.t('appLinkAccepted')) && result.includes(util.t('appLinkMatched')))
})
