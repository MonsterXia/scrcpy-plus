// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('./device-profiles.cjs')

const harmony = { platform: 'harmony', key: 'harmony-demo', name: 'Harmony fixture', connectionGeneration: 1,
  connectionId: 'harmony-demo', transport: 'usb', state: 'ready', ohosVersion: '6.0', sdkVersion: '20' }
const pixel = { platform: 'android', key: 'android:pixel', name: 'Pixel fixture', androidAttachment: 1,
  connectionId: 'pixel', transport: 'usb', state: 'ready' }
const phone = { platform: 'ios', key: 'ios:0123456789abcdef', name: 'iPhone fixture', connectionGeneration: 1,
  connectionId: '0123456789abcdef', transport: 'usb', state: 'ready' }
const locked = { ...phone, key: 'ios:fedcba9876543210', connectionId: 'fedcba9876543210',
  name: 'Untrusted fixture', state: 'unauthorized', connectionGeneration: 2 }
const targets = [harmony, pixel, phone, locked]
const links = ['application', 'files', 'screenshot', 'shell', 'hilog', 'process', 'layout', 'webview']

// Browsing capabilities must not open a tool. Block device requests at the
// Electron boundary even when the renderer catches an unexpected rejection.
exports.simulate = audit => {
  const shared = ['getBundles', 'getBundleInfos', 'getProcesses', 'getWebviews', 'dumpWindowHierarchy',
    'screencap', 'createShell', 'activateShell', 'openDeviceLogs', 'startBundle']
  const commands = [...shared, ...shared.map(name => 'android:' + name), 'android:selectTools',
    'runDeviceFiles', 'ios:workspace', 'ios:wdaSnapshot', 'runWorkspaceShortcut', 'diagnoseDevices',
    'openTemporaryAndroidMirror', 'iosSetup', 'openHdcCli', 'getHarmonyOverview']
  return Object.fromEntries(commands.map(channel => [channel, () => {
    audit.commands.push([channel])
    throw Error('Unexpected tool request: ' + channel)
  }]))
}

exports.drive = async context => {
  const { page, app, act, audit, capture, disk, waitFor } = context
  const { row, refresh, language } = controls(context, targets)
  const panel = page.locator('#panel-tools[aria-hidden="false"]')
  const picker = panel.locator('select#tools-device')
  const selected = row(2).getByRole('checkbox')
  const navigate = id => act(page.locator('[data-navigation="' + id + '"]'), 'press', 'Enter')
  async function open(title) {
    await navigate('tools')
    await panel.getByRole('heading', { name: title, exact: true }).waitFor()
    await page.locator('[data-navigation="tools"][aria-current="page"]').waitFor()
    await waitFor(async () => (await disk('main')).panel === 'tools', 'saved tools panel')
  }
  async function check(name, target, expectedDetails = []) {
    if (target) {
      await act(picker, 'selectOption', target.key)
      await waitFor(async () => (await disk('main')).overviewTarget?.key === target.key, 'saved tool device')
      assert.equal((await disk('main')).mirrorTarget.key, harmony.key)
    } else {
      assert.ok(await picker.isDisabled())
    }
    assert.equal(await picker.inputValue(), target?.key ?? '')
    const state = await panel.evaluate(el => {
      const { left, right } = el.getBoundingClientRect()
      const disabled = []
      for (const control of el.querySelectorAll('#tools-device, [data-tool-link]')) {
        const box = control.getBoundingClientRect()
        if (!box.width || !box.height || box.left < left - 1 || box.right > right + 1 ||
            control.scrollWidth > control.clientWidth + 1) throw Error('Clipped control: ' + (control.dataset.toolLink || control.id))
        const id = control.dataset.toolLink
        if (!id || id === 'overview') continue
        if (!control.innerText.trim()) throw Error('Empty tool label: ' + id)
        if (control.matches(':disabled, [aria-disabled="true"]')) disabled.push(id)
      }
      return { width: innerWidth, disabled, ids: [...el.querySelectorAll('[data-tool-link]')]
        .map(control => control.dataset.toolLink).filter(id => id !== 'overview') }
    })
    assert.ok(state.width > 0 && state.width <= 960)
    assert.deepEqual(state.ids.sort(), [...links].sort())
    const blocked = target?.state !== 'ready' ? links : target.platform === 'ios' ? ['shell'] : []
    assert.deepEqual(state.disabled.sort(), [...blocked].sort())
    const hint = await panel.locator('#tool-availability').innerText()
    if (!target) assert.match(hint, /connect a device|连接设备/i)
    else if (target === locked) assert.match(hint, /trust|信任/i)
    else assert.match(hint, /mirroring selection|投屏勾选/i)
    if (target === phone) {
      assert.match(await panel.locator('[data-tool-link="shell"]').innerText(), /interactive shell|交互式终端/)
      assert.match(await panel.locator('[data-tool-link="files"]').innerText(), /file-sharing|文件共享/)
      assert.match(await panel.locator('[data-tool-link="layout"]').innerText(), /WDA/)
      assert.match(await panel.locator('[data-tool-link="webview"]').innerText(), /Safari/)
    }
    const trace = await audit()
    assert.deepEqual(trace.commands, [])
    assert.deepEqual(trace.details, expectedDetails)
    await capture('tools-' + name, { device: target?.key ?? null, ...state })
  }
  await (await app.browserWindow(page)).evaluate(win => win.setSize(960, 640))
  await page.waitForFunction(() => window.innerWidth <= 960)
  await language('en-US', 'light')
  await open('Device tools')
  const toggle = page.locator('[data-action="toggle-tools"]')
  await act(toggle, 'press', 'Space')
  await page.locator('#device-tool-links').waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await check('empty-en')
  await navigate('devices')
  await refresh(targets)
  await act(selected, 'check')
  await open('Device tools')
  await check('android-en', pixel)
  await check('harmony-en', harmony)
  await check('locked-en', locked)
  await check('ios-en', phone)
  await language('zh-CN', 'dark')
  assert.ok(await selected.isChecked())
  await open('设备工具')
  await check('harmony-zh', harmony)
  await check('ios-zh', phone)
  await check('locked-zh', locked)
  await check('android-zh', pixel)
  await act(panel.locator('[data-tool-link="overview"]'), 'press', 'Enter')
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  await overview.locator('[data-overview-field="name"]').filter({ hasText: pixel.name }).waitFor()
  assert.equal(await overview.locator('#workspace-device').inputValue(), pixel.key)
  await page.locator('#device-tool-links [data-navigation="overview"][aria-current="page"]').waitFor()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  await capture('tools-overview-zh')
  await navigate('devices')
  assert.ok(await selected.isChecked())
  assert.ok(!await row(0).getByRole('checkbox').isChecked())
  assert.ok(!await row(1).getByRole('checkbox').isChecked())
  assert.equal((await disk('main')).mirrorTarget.key, harmony.key)
  const trace = await audit()
  assert.deepEqual(trace.details, [pixel.key])
  assert.deepEqual(trace.commands, [])
  await capture('tools-selection-zh')
  await refresh([])
  await open('设备工具')
  await check('empty-zh', undefined, [pixel.key])
}
