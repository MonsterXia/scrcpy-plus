// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')

test('opening a deployment freezes the selected device order and attachment across refreshes', async t => {
  const createRoot = setup()
  const phones = ['first', 'second'].map((name, i) => ({
    key: 'android:' + name, name, connectionId: name, androidAttachment: 10 + i,
    platform: 'android', transport: 'usb', state: 'ready',
  }))
  const initial = [phones[1].key, phones[0].key]
  const calls = []
  const main = {
    getMainStore: async () => [],
    async projectDeployment(value) { calls.push(value); return { error: 'invalid' } },
  }
  const Panel = load('src/renderer/main/components/devices/AutomationPanel.tsx', {
    'common/util': { t: key => key },
  }, { main, getComputedStyle }).default
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const render = targets => React.act(async () => root.render(React.createElement(Panel, {
    active: true, initial, targets, sessions: [], setBusy() {},
  })))
  const click = selector => React.act(async () => document.querySelector(selector).click())
  await render(phones)
  await click('[data-action="flow-json"]')
  const script = { version: 1, project: { apps: { check: { android: 'org.example.check' } } },
    steps: [{ action: 'open_app', app: 'check' }] }
  await React.act(async () => {
    const area = document.querySelector('[data-flow="json"]')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area, JSON.stringify(script))
    area.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click('[data-action="flow-apply"]')
  await click('[data-action="flow-deploy"]')
  phones[0].name = 'replacement'
  phones[0].androidAttachment++
  await render(phones.slice(0, 1))
  assert.deepEqual([...document.querySelectorAll('[data-deploy-device]')].map(el => el.dataset.deployDevice), initial)
  await click('[data-choose="android"]')
  assert.deepEqual(Array.from(calls[0].targets, t => [t.name, t.androidAttachment]), [['second', 11], ['first', 10]])
  assert.equal(JSON.stringify(calls[0].project), JSON.stringify(script.project))
})

test('changing project app discards its APK confirmation and finished rows cannot run again', async t => {
  const createRoot = setup()
  const project = { apps: {
    first: { android: 'org.example.one' }, second: { android: 'org.example.two' },
  } }
  const original = structuredClone(project)
  const targets = [{ key: 'android:fixture', name: 'Test', platform: 'android' }]
  const requests = []
  const main = {
    async projectDeployment(value) {
      requests.push(value)
      if (value.command === 'discard') return {}
      const id = value.app || value.id
      const done = value.command === 'confirm'
      const identifier = project.apps[id].android
      return { preview: { id, state: done ? 'finished' : 'preview', rows: [{
        key: targets[0].key, platform: 'android', file: '<sample>.apk', user: '10',
        expected: identifier, metadata: { identifier, version: '1.2' },
        status: done ? 'success' : 'ready',
      }] } }
    },
  }
  const Dialog = load('src/renderer/main/components/devices/DeploymentDialog.tsx', {
    'common/util': { t: key => key },
  }, { main, getComputedStyle }).default
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  await React.act(async () => root.render(React.createElement(Dialog, { project, targets, close() {} })))
  const find = selector => document.querySelector(selector)
  const click = selector => React.act(async () => find(selector).click())
  const confirm = '[data-action="deploy-confirm"]'
  const choose = '[data-choose="android"]'
  assert.ok(find(confirm).disabled)
  await click(choose)
  assert.equal(find(confirm).disabled, false)
  assert.ok(document.body.textContent.includes('<sample>.apk'))
  assert.equal(find('sample'), null)
  await React.act(async () => {
    find('select').value = 'second'
    find('select').dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.ok(find(confirm).disabled)
  assert.equal(find('[data-status="ready"]'), null)
  assert.deepEqual(requests.map(({ command, id }) => [command, id]), [['choose', undefined], ['discard', 'first']])
  await click(choose)
  await click(confirm)
  assert.equal(find(confirm), null)
  assert.equal(find(choose), null)
  assert.ok(find('[data-status="success"]').textContent.includes('org.example.two'))
  assert.deepEqual(requests.map(({ command, id, app }) => [command, id || app]), [
    ['choose', 'first'], ['discard', 'first'], ['choose', 'second'], ['confirm', 'second'],
  ])
  assert.deepEqual(project, original)
})

test('an environment rechecks local packages for each alias and discards a late preview after close', async t => {
  const createRoot = setup()
  const project = { apps: {
    first: { android: 'org.example.one' }, second: { android: 'org.example.two' },
  } }
  const environment = '770284ea-ecb6-42db-80bb-8131bb70556f'
  const targets = [{ key: 'android:fixture', name: 'Test', platform: 'android' }]
  const requests = []
  const finish = Promise.withResolvers()
  const main = {
    async projectDeployment(value) {
      requests.push(value)
      if (value.command === 'discard') return {}
      if (value.app === 'second') await finish.promise
      return { preview: { id: value.app, state: 'preview', rows: [{
        key: targets[0].key, platform: 'android', file: value.app + '.apk',
        expected: project.apps[value.app].android, status: 'ready',
      }] } }
    },
  }
  const Dialog = load('src/renderer/main/components/devices/DeploymentDialog.tsx', {
    'common/util': { t: key => key },
  }, { main, getComputedStyle }).default
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await React.act(async () => root.render(React.createElement(Dialog, { project, environment, targets, close() {} })))
  const confirm = () => document.querySelector('[data-action="deploy-confirm"]')
  assert.equal(confirm().disabled, false)
  assert.ok(document.body.textContent.includes('first.apk'))
  await React.act(async () => {
    const select = document.querySelector('select')
    select.value = 'second'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(confirm().disabled, true)
  assert.equal(document.body.textContent.includes('first.apk'), false)
  await React.act(async () => root.unmount())
  await React.act(async () => finish.resolve())
  assert.deepEqual(requests.map(r => [r.command, r.app ?? r.id, r.environment]), [
    ['restore', 'first', environment], ['discard', 'first', undefined],
    ['restore', 'second', environment], ['discard', 'second', undefined],
  ])
})

test('smoke confirmation respects strict coverage and coordinate review before handoff', async t => {
  const createRoot = setup()
  const metadata = { identifier: 'org.example.test', version: '2', versionCode: '20' }
  const project = { apps: { demo: { android: metadata.identifier } } }
  const targets = [{ key: 'android:one', name: 'Test', state: 'ready', platform: 'android' }]
  const steps = [{ action: 'tap', platform: 'android', x: 0.5, y: 0.5 }]
  const calls = []
  const main = {
    async projectDeployment({ command }) {
      const finished = command === 'confirm'
      return { preview: { id: 'plan', state: finished ? 'finished' : 'preview', rows: [{
        key: targets[0].key, platform: 'android', user: '0', expected: metadata.identifier, metadata,
        installed: metadata, status: finished ? 'success' : 'ready',
      }] } }
    },
    async phoneWorkflow({ command }) {
      assert.equal(command, 'tap-orientations')
      return { orientations: ['portrait'] }
    },
  }
  const Dialog = load('src/renderer/main/components/devices/DeploymentDialog.tsx', {
    'common/util': { t: key => key },
  }, { main, getComputedStyle }).default
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const render = (requireAssertions, activeSteps = steps) => React.act(async () => root.render(React.createElement(Dialog, {
    project, targets, script: { version: 1, steps: activeSteps, project }, close() {}, requireAssertions,
    // Even during an empty live refresh the original Android tap requires review.
    review: { active: true, targets: [], steps: activeSteps, name: key => key, suggestions: new WeakMap() },
    smoke: (id, devices) => calls.push([id, ...devices]),
  })))
  const click = selector => React.act(async () => document.querySelector(selector).click())
  await render(true)
  await click('[data-choose="android"]')
  await click('[data-action="deploy-confirm"]')
  const confirm = '[data-action="deploy-smoke"]'
  assert.ok(document.querySelector(confirm).disabled)
  await render(false, [{ action: 'open_link', app: 'demo', url: 'notes://reader?key={token}', marker: 'Reader' }])
  assert.ok(document.querySelector(confirm).disabled)
  assert.ok(!document.querySelector('[data-bindings="run"]'))
  await render(false)
  await click(confirm)
  assert.deepEqual(calls, [])
  await click('[data-action="flow-risk-cancel"]')
  assert.deepEqual(calls, [])
  await click(confirm)
  await click('[data-action="flow-risk-run"]')
  assert.deepEqual(calls, [['plan', 'android:one']])
})
