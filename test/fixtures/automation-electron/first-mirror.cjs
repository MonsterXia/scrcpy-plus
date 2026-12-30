// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('../device-profiles.cjs')

const pixel = { platform: 'android', key: 'android:pixel', name: 'Pixel fixture', androidAttachment: 1,
  connectionId: 'pixel', transport: 'usb', state: 'ready' }
const phone = { platform: 'ios', key: 'ios:0123456789abcdef', name: 'iPhone fixture', connectionGeneration: 2,
  connectionId: '0123456789abcdef', transport: 'usb', state: 'ready' }
// HDC discovery can omit transport even for a USB target.
const harmony = { platform: 'harmony', key: 'harmony-demo', name: 'Harmony fixture', connectionGeneration: 3,
  connectionId: 'harmony-demo', state: 'ready', ohosVersion: '6.0', sdkVersion: '20' }

// The actual renderer polls these sessions. A running session has no frame
// or input evidence until the simulated mirror reports it separately.
exports.simulate = (audit, inventory) => {
  globalThis.mirrorInventory = inventory
  audit.diagnoses = []
  return {
    getMirrorLayout: () => 'independent',
    getMirrorSessions() {
      audit.session = structuredClone(globalThis.firstMirrorSession ?? null)
      return audit.session ? [audit.session] : []
    },
    showScreencast(_, key) {
      audit.commands.push(['start', key])
      const target = inventory.find(item => item.key === key && item.state === 'ready')
      assert.ok(target && !globalThis.firstMirrorSession)
      globalThis.firstMirrorSession = { id: 'window-' + key, deviceKey: key, state: 'running',
        platform: target.platform, name: target.name }
    },
    focusMirror(_, key) {
      audit.commands.push(['focus', key])
      assert.equal(globalThis.firstMirrorSession?.deviceKey, key)
    },
    stopMirrorSession(_, id) {
      audit.commands.push(['stop', id])
      assert.equal(globalThis.firstMirrorSession?.id, id)
      delete globalThis.firstMirrorSession
    },
    openIosMirror() {
      audit.commands.push(['openIosMirror'])
      throw Error('Unexpected iOS setup request')
    },
    diagnoseDevices(_, platform) {
      audit.diagnoses.push(platform)
      const key = inventory.find(item => item.platform === platform)?.key
      if (platform === 'ios') return [{ stage: 'trust', result: 'trustRequired', key }]
      return [{ stage: platform === 'android' ? 'adb' : 'debug', result: 'unauthorized', key }]
    },
  }
}

async function workspace(context, restored) {
  const { app, page, act, capture, audit, disk, waitFor } = context
  const { panel, language } = controls(context)
  const guide = panel.locator('[data-first-mirror]')
  const button = name => panel.locator('[data-action="first-mirror-' + name + '"]')
  const press = (name, key = 'Enter') => act(button(name), 'press', key)
  const dialog = page.getByRole('dialog')
  const phase = async (value, name) => {
    await panel.locator('[data-first-mirror][data-first-phase="' + value + '"]').waitFor()
    assert.equal(await panel.locator('[data-action="first-mirror-finish"]:enabled').count(), Number(value === 'operated'))
    if (name) {
      await guide.scrollIntoViewIfNeeded()
      const width = await guide.evaluate(element => {
        const { left, right } = element.getBoundingClientRect()
        for (const control of element.querySelectorAll('button, select')) {
          const box = control.getBoundingClientRect()
          if (!box.width || !box.height || box.left < left - 1 || box.right > right + 1 ||
              control.scrollWidth > control.clientWidth + 1) throw Error('Clipped control: ' + control.innerText)
        }
        return innerWidth
      })
      assert.ok(width > 0 && width <= 960)
      const message = await guide.locator('[aria-live="polite"]').innerText()
      assert.match(message, restored ? /[\u4e00-\u9fff]/ : /[A-Za-z]+ [A-Za-z]+/)
      await capture(name, { width, phase: value, message })
    }
  }
  const refresh = async devices => {
    if (devices) await app.evaluate((_, next) => globalThis.mirrorInventory.splice(0, Infinity, ...next), devices)
    await act(panel.locator('[data-action="refresh-devices"]'))
    await panel.locator('[data-action="refresh-devices"]:enabled').waitFor()
  }
  const report = async (device, progress, name = device.platform + '-' + progress) => {
    const generation = device.androidAttachment ?? device.connectionGeneration
    const evidence = { phase: progress, generation }
    await app.evaluate((_, next) => { globalThis.firstMirrorSession.firstMirror = next }, evidence)
    await refresh()
    assert.deepEqual((await audit()).session.firstMirror, evidence)
    await phase(progress, name)
  }
  const connect = async device => {
    const { platform } = device
    const choice = guide.locator('[data-first-platform="' + platform + '"]')
    await act(choice, 'press', 'Space')
    await phase('connect', platform + '-connect')
    assert.equal(await choice.getAttribute('aria-pressed'), 'true')
    const preparation = { android: /USB debugging/, ios: /iPhone.*信任.*开发者模式.*WDA/, harmony: /USB 调试.*HDC/ }
    assert.match(await guide.innerText(), preparation[platform])
    await refresh([{ ...device, state: 'unauthorized' }])
    await phase('authorize', platform + '-authorize')
    assert.match(await guide.innerText(), restored ? /拒绝.*重新连接/ : /declined.*reconnect/i)
    assert.equal(await guide.locator('[data-action="first-mirror-start"]:enabled').count(), 0)
    await press('diagnose')
    const result = platform === 'ios' ? 'trustRequired' : 'unauthorized'
    await dialog.locator('[data-result="' + result + '"]').waitFor()
    assert.equal(await dialog.locator('select').inputValue(), platform)
    await capture(platform + '-diagnosis')
    await act(dialog.locator('select'), 'press', 'Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await button('diagnose').evaluate(node => document.activeElement === node))
    await refresh([device])
    await phase('ready', platform + '-ready')
    assert.equal(await guide.locator('select').inputValue(), device.key)
  }
  const start = async (device, previous = []) => {
    assert.deepEqual((await audit()).commands, previous)
    await press('start')
    await panel.locator('[data-session-row="' + device.key + '"]').waitFor()
    await phase('waiting', device.platform + '-waiting')
    assert.deepEqual((await audit()).commands, [...previous, ['start', device.key]])
  }
  const dismiss = async action => {
    await press(action, 'Space')
    await button('open').waitFor()
    assert.ok(await guide.isHidden())
    assert.ok(await button('open').evaluate(node => document.activeElement === node))
    await waitFor(async () => (await disk('main')).firstMirrorDismissed === true, 'dismissed guide')
    await capture('first-mirror-' + action, { dismissed: (await disk('main')).firstMirrorDismissed })
  }
  await (await app.browserWindow(page)).evaluate(win => win.setSize(960, 640))
  await page.waitForFunction(() => window.innerWidth <= 960)
  if (restored) {
    await button('open').waitFor()
    assert.ok(await guide.isHidden())
    assert.equal((await disk('main')).firstMirrorDismissed, true)
    await language('zh-CN', 'dark')
    await press('open')
    await guide.locator('[data-first-platform="android"]:focus').waitFor()
  } else {
    await phase('choose')
    assert.notEqual((await disk('main')).firstMirrorDismissed, true)
    await language('en-US', 'light')
  }
  await phase('choose', restored ? 'reopened-zh' : 'empty-en')
  assert.match(await button('skip').innerText(), restored ? /跳过/ : /skip/i)
  return { panel, button, press, dialog, phase, refresh, report, connect, start, dismiss }
}

exports.drive = async context => {
  const { act, capture, audit } = context
  const { button, press, dialog, phase, refresh, report, connect, start, dismiss } = await workspace(context, false)
  await press('demo')
  await dialog.getByRole('heading', { name: /Local samples/ }).waitFor()
  await dialog.locator('[data-zoom] img').nth(2).waitFor()
  await act(dialog.locator('[data-zoom]').first(), 'press', '=')
  await dialog.locator('[data-zoom="1.25"]').nth(2).waitFor()
  await capture('demo-en')
  await act(dialog.locator('footer button'), 'press', 'Enter')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await button('demo').evaluate(node => document.activeElement === node))
  await phase('choose', 'demo-closed-en')
  assert.deepEqual((await audit()).diagnoses, [])
  await connect(pixel)
  await start(pixel)
  await report(pixel, 'painted')
  await press('focus')
  await phase('painted')
  await report(pixel, 'operated')
  await refresh([])
  await phase('lost', 'android-disconnected')
  // The session still has the old successful operation. It cannot be
  // attributed to a new attachment reusing the same Android device key.
  const next = { ...pixel, androidAttachment: 2 }
  await refresh([next])
  assert.deepEqual((await audit()).session.firstMirror, { phase: 'operated', generation: 1 })
  await phase('waiting', 'android-stale')
  await report(next, 'painted', 'android-recovered')
  await dismiss('skip')
  const trace = await audit()
  assert.deepEqual(trace.diagnoses, ['android'])
  assert.deepEqual(trace.commands, [['start', pixel.key], ['focus', pixel.key]])
}

exports.restored = async context => {
  const { audit, act } = context
  const { panel, phase, refresh, report, connect, start, dismiss } = await workspace(context, true)
  await connect(phone)
  await start(phone)
  await report(phone, 'painted')
  await report(phone, 'operated')
  await act(panel.locator('[data-session-row] [data-action="stop"]'), 'press', 'Enter')
  await phase('ready')
  await refresh([])
  await connect(harmony)
  const iosCommands = [['start', phone.key], ['stop', 'window-' + phone.key]]
  await start(harmony, iosCommands)
  await report(harmony, 'painted')
  await report(harmony, 'operated')
  await dismiss('finish')
  const trace = await audit()
  assert.deepEqual(trace.diagnoses, ['ios', 'harmony'])
  assert.deepEqual(trace.commands, [...iosCommands, ['start', harmony.key]])
}
