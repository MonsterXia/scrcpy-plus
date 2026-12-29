// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const language = require('./helpers/load-automation.cjs')('src/common/util.ts')

function target(platform, serial) {
  return {
    platform, key: platform + ':' + serial, name: 'private-name', connectionId: serial, model: serial,
    transport: 'usb', state: 'ready', connectionGeneration: 7,
    ...(platform === 'android' && { androidAttachment: 2 }),
  }
}
const android = target('android', 'private-android')
const harmony = target('harmony', 'private-harmony')
const iphone = target('ios', 'private-iphone')
const runner = target('ios', 'private-runner')
const busy = { stage: 'usb', result: 'busy', key: android.key }
const unauthorized = { stage: 'adb', result: 'unauthorized', key: android.key }
const recovered = { stage: 'adb', result: 'authorized', key: android.key }
const help = 'section[role="dialog"] [data-help="troubleshooting"]'
const row = ({ stage, result }) => '[data-stage="' + stage + '"][data-result="' + result + '"]'
const action = key => 'button[data-action="' + key + '"]'
const guide = step => row(step) + ' ' + action('troubleshoot')

async function fixture(t, locale = 'en-US') {
  language.i18n.locale(locale)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const jobs = [], unexpected = []
  const main = new Proxy({
    diagnoseDevices(...args) {
      const job = { args, ...Promise.withResolvers() }
      jobs.push(job)
      return job.promise
    },
  }, {
    get(obj, key) {
      if (key in obj) return obj[key]
      return async () => { unexpected.push(key) }
    },
  })
  const Diagnostics = load('src/renderer/main/components/devices/Diagnostics.tsx',
    { 'common/util': language }, { main, getComputedStyle }).default
  t.after(async () => {
    await React.act(async () => root.unmount())
    host.remove()
    assert.deepEqual(unexpected, [], 'No mirror actions, uploads or other IPC')
  })
  const get = selector => host.querySelector(selector)
  const render = (targets, sessions = []) => React.act(async () => {
    root.render(React.createElement(Diagnostics, { targets, sessions, active: true }))
  })
  const click = selector => React.act(async () => {
    const button = get(selector)
    assert.ok(button && !button.disabled, selector)
    button.focus()
    button.click()
  })
  const key = key => React.act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  const choose = platform => React.act(async () => {
    const select = get('dialog select')
    select.value = platform
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const finish = (steps, job = jobs.at(-1)) => React.act(async () => job.resolve(steps))
  function waiting(platform) {
    assert.equal(get('dialog select').value, platform)
    assert.deepEqual(jobs.at(-1).args, [platform])
    assert.ok(get(action('cancel-diagnosis')))
    assert.equal(get('[data-stage]'), null)
    assert.equal(get(help), null)
  }
  await render([android, harmony, iphone, runner])
  assert.equal(jobs.length, 0)
  await click(action('diagnose'))
  waiting('android')
  return { get, render, jobs, click, key, choose, finish, waiting }
}

const scenarios = {
  android: [
    [busy, 'usb-busy', 'guideBusy'],
    [unauthorized, 'android-authorization', 'guideAndroidPrompt'],
  ],
  harmony: [
    [{ stage: 'hdc', result: 'hdcFailed' }, 'hdc', 'guideHdcPath'],
    [{ stage: 'control', result: 'controlFailed', key: harmony.key }, 'control', 'guideControl'],
    [{ stage: 'paint', result: 'noPaint', key: harmony.key }, 'paint', 'guideFirstFrame'],
  ],
  ios: [
    [{ stage: 'trust', result: 'trustRequired', key: iphone.key }, 'trust', 'guideTrust'],
    [{ stage: 'wda', result: 'wdaMissing', key: runner.key, generation: 7, action: 'prepare' }, 'wda', 'guideWda'],
  ],
}

for (const locale of ['en-US', 'zh-CN']) {
  test(locale + ' · local instructions match each failure, preserve focus and retest only the selected platform', async t => {
    const { get, jobs, click, key, choose, finish, waiting } = await fixture(t, locale)
    const catalog = require('../src/common/langs/' + locale + '.json')
    for (const [platform, cases] of Object.entries(scenarios)) {
      if (platform !== 'android') await choose(platform)
      waiting(platform)
      await finish(cases.map(([step]) => ({ ...step, detail: 'private-diagnostic-output' })))
      const count = jobs.length
      for (const [step, topic, message] of cases) {
        const opener = get(guide(step))
        await click(guide(step))
        const body = get(help)
        assert.equal(body.dataset.topic, topic)
        const checks = [...body.querySelectorAll('ol li')].map(item => item.textContent)
        assert.ok(checks.length >= 2 && checks.includes(catalog[message]), topic)
        const privacy = body.querySelector('[data-privacy]').textContent
        assert.equal(privacy, catalog.guideShare)
        assert.match(privacy, locale === 'zh-CN' ? /遮盖.*序列号.*UDID.*不会自动上传/ : /remove.*serial numbers.*UDID.*nothing is uploaded automatically/i)
        assert.doesNotMatch(get('dialog').outerHTML, /private-|https?:\/\//)
        const dialog = body.closest('section[role="dialog"]')
        assert.ok(dialog.contains(document.activeElement))
        await key('Tab')
        assert.ok(dialog.contains(document.activeElement))
        if (step === cases[0][0]) await key('Escape')
        else await click(action('help-back'))
        assert.equal(get(help), null)
        assert.equal(document.activeElement, opener)
        assert.equal(get('dialog select').value, platform)
        assert.equal(jobs.length, count)
      }
      const [last] = cases.at(-1)
      await click(guide(last))
      await click(action('help-retest'))
      assert.equal(jobs.length, count + 1)
      waiting(platform)
      const success = platform === 'android' ? recovered : { stage: last.stage, result: 'confirmed', key: last.key }
      await finish([success])
      assert.ok(get(row(success)))
      assert.equal(get(action('troubleshoot')), null)
    }
    assert.deepEqual(jobs.map(job => job.args), [
      ['android'], ['android'], ['harmony'], ['harmony'], ['ios'], ['ios'],
    ])
  })
}

test('changing platforms drops pending responses even after switching back to Android', async t => {
  const { get, choose, jobs, waiting, finish, click } = await fixture(t)
  await choose('harmony')
  await choose('android')
  assert.equal(jobs.length, 3)
  await finish([busy], jobs[0])
  waiting('android')
  await finish([recovered])
  await finish([{ stage: 'hdc', result: 'hdcFailed' }], jobs[1])
  assert.ok(get(row(recovered)))
  assert.equal(get(action('troubleshoot')), null)
  await click(action('retest'))
  waiting('android')
  await finish([unauthorized])
  assert.ok(get(guide(unauthorized)))
})

test('changing target, connection generation or Android attachment invalidates visible and pending guidance', async t => {
  const { render, get, jobs, click, finish, waiting } = await fixture(t)
  await finish([busy])
  for (const replacement of [
    target('android', 'private-replacement'),
    { ...android, connectionGeneration: 8 },
    { ...android, androidAttachment: 3 },
  ]) {
    await click(guide(busy))
    assert.ok(get(help))
    const count = jobs.length
    await render([replacement])
    waiting('android')
    const stale = jobs.at(-1)
    await render([android])
    waiting('android')
    assert.equal(jobs.length, count + 2)
    await finish([unauthorized], stale)
    waiting('android')
    await finish([busy])
    assert.ok(get(guide(busy)))
  }
})

test('cancel and Escape close pending checks and quarantine late success or failure across reopen', async t => {
  const { click, get, key, jobs, waiting, finish } = await fixture(t)
  await click(action('cancel-diagnosis'))
  assert.equal(get('dialog'), null)
  assert.equal(document.activeElement, get(action('diagnose')))
  await click(action('diagnose'))
  await finish([busy], jobs[0])
  waiting('android')
  await key('Escape')
  assert.equal(get('dialog'), null)
  await click(action('diagnose'))
  await finish([recovered])
  await React.act(async () => jobs[1].reject(Error('private-late-error')))
  assert.equal(jobs.length, 3)
  assert.ok(get(row(recovered)))
  assert.equal(get(action('troubleshoot')), null)
  assert.doesNotMatch(get('dialog').outerHTML, /private-/)
})

test('a stale iPhone generation cannot offer WDA instructions or prepare the replacement device', async t => {
  const { get, choose, jobs, click, render, finish, waiting } = await fixture(t)
  const wda = { stage: 'wda', key: runner.key, generation: 7, result: 'wdaMissing', action: 'prepare' }
  await choose('ios')
  await finish([{ ...wda, generation: 6 }])
  assert.ok(get(row({ stage: 'appleUsb', result: 'reconnecting' })))
  assert.equal(get(row(wda)), null)
  assert.equal(get('[data-open-ios]'), null)
  await click(action('retest'))
  await finish([wda])
  await click(guide(wda))
  assert.equal(get(help).dataset.topic, 'wda')
  const session = { id: 'private-session', name: 'private-name', deviceKey: runner.key, platform: 'ios', state: 'waiting' }
  await render([iphone, runner], [session])
  waiting('ios')
  const stale = jobs.at(-1)
  await render([iphone, runner], [{ ...session, state: 'running' }])
  waiting('ios')
  await finish([wda], stale)
  waiting('ios')
  await finish([{ stage: 'wda', result: 'confirmed', generation: 7, key: runner.key }])
  assert.equal(get(action('troubleshoot')), null)
  assert.equal(get('[data-open-ios]'), null)
})
