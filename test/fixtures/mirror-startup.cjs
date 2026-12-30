// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { controls } = require('./device-profiles.cjs')
const en = require('../../src/common/langs/en-US.json')
const zh = require('../../src/common/langs/zh-CN.json')

const pixel = { key: 'android:pixel', connectionId: 'pixel', name: 'Pixel fixture', platform: 'android',
  transport: 'usb', state: 'ready', androidUsbSource: 'adb', androidAttachment: 1 }
const other = { ...pixel, key: 'android:other', connectionId: 'other', name: 'Other fixture', androidAttachment: 2 }
const ios = { key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', name: 'iPhone fixture',
  platform: 'ios', transport: 'usb', state: 'ready', connectionGeneration: 1 }
const phones = [pixel, other, ios]
const group = { name: 'Startup set', layout: 'merged', ids: phones.map(device => device.platform + '/' + device.key) }
const singleRule = { enabled: true, layout: 'independent', ids: group.ids.slice(0, 1) }

// Replace discovery and physical windows. Use the production controller and
// the same main store as the real group editor, including its change events.
exports.simulate = (app, inventory, audit, mainStore) => {
  const { createMirrorStartup } = require(path.join(app.getAppPath(), 'mirrorStartup.cjs'))
  const { default: JsonFileStore } = require(path.join(app.getAppPath(), 'JsonFileStore.cjs'))
  const sessions = new Map()
  const current = key => inventory.find(item => item.key === key)
  let layout = 'independent'
  globalThis.mirrorInventory = inventory
  audit.unexpected = []
  async function start(kind, key) {
    audit.commands.push([kind, key])
    const target = current(key)
    assert.ok(target?.state === 'ready' && !sessions.has(key), 'Unexpected mirror request')
    if (process.env.PLUS_VERIFY_SCENE === 'partial' && key === ios.key) throw Error('Simulated first-frame failure')
    sessions.set(key, { ...target, id: key, deviceKey: key, state: 'running' })
  }
  const startup = createMirrorStartup({
    store: new JsonFileStore(path.join(process.env.SCRCPY_PLUS_PROFILE, 'data', 'mirror-startup.json')),
    groups: {
      getForUpdate: key => mainStore.getMainStore(undefined, key),
      set: (key, value) => mainStore.setMainStore(undefined, key, value),
    },
    current, sessions: () => [...sessions.values()],
    verifyIos: async target => {
      assert.equal(target.key, ios.key)
      return globalThis.simulatedTrust ?? 'ready'
    },
    start: key => start('auto', key),
    hasMerged: () => layout === 'merged',
    layout(mode, keys) {
      audit.commands.push(['layout', mode, keys])
      layout = mode
    },
  })
  app.once('before-quit', () => startup.dispose())
  const handlers = {
    getDevices() {
      audit.discoveries++
      const devices = { targets: [...inventory], errors: [] }
      void startup.discovered(devices).catch(() => audit.unexpected.push('discovery failed'))
      return devices
    },
    mirrorStartup: (_, request) => startup.request(request),
    getMirrorSessions: () => [...sessions.values()],
    getMirrorLayout: () => layout,
    showScreencast(_, key) {
      startup.manual(key)
      return start('manual', key)
    },
    stopMirrorSession(_, id) {
      audit.commands.push(['stop', id])
      assert.ok(sessions.delete(id), 'Unknown session')
    },
  }
  for (const channel of ['phoneWorkflow', 'mergedVideo', 'androidRecording', 'setReportRecording', 'syncTap',
    'compareMirror', 'projectDeployment', 'openIosMirror', 'pairWirelessAndroid', 'cancelWirelessAndroidPair',
    'connectWirelessAndroid', 'openTemporaryAndroidMirror', 'restoreMirrorGroup', 'applyMirrorLayout']) {
    handlers[channel] = () => {
      audit.unexpected.push(channel)
      throw Error('Unexpected startup operation: ' + channel)
    }
  }
  return handlers
}

function workspace(context) {
  const { page, app, act, audit, disk } = context
  const { panel, row, language } = controls(context, phones)
  const dialog = page.getByRole('dialog')
  const field = name => dialog.locator('[data-startup-' + name + ']')
  const session = device => panel.locator('[data-session-row="' + device.key + '"]')
  const opener = panel.locator('[data-action="mirror-startup"]')
  const ready = () => panel.locator('[data-action="refresh-devices"]:enabled').waitFor()
  async function discover(devices) {
    const before = (await audit()).discoveries
    await app.evaluate((_, targets) => { globalThis.mirrorInventory.splice(0, Infinity, ...targets) }, devices)
    await act(panel.locator('[data-action="refresh-devices"]'))
    await ready()
    assert.ok((await audit()).discoveries > before)
    assert.equal(await panel.locator('[data-device-row], [data-session-row]').count(), devices.length)
  }
  async function check(commands, active = [], layout = 'independent') {
    const result = await audit()
    assert.deepEqual(result.unexpected, [])
    assert.deepEqual(result.commands, commands)
    assert.equal(await panel.locator('[data-session-row]').count(), active.length)
    for (const device of active) await session(device).waitFor()
    await panel.locator('[data-layout="' + layout + '"][aria-pressed="true"]').waitFor()
    assert.deepEqual(await disk('phone-workflows'), {})
    assert.deepEqual(await disk('phone-workflow-history'), {})
  }
  async function status(phase, members) {
    await dialog.locator('[data-startup-phase="' + phase + '"]').waitFor()
    assert.deepEqual(await field('member').evaluateAll(rows => rows.map(row => row.dataset.startupMember)), members)
  }
  async function open(phase, members) {
    await opener.focus()
    await page.keyboard.press('Enter')
    await status(phase, members)
    const lang = await page.locator('html').getAttribute('lang') === 'en-US' ? en : zh
    await dialog.getByText(lang.startupHeading, { exact: true }).waitFor()
    await dialog.getByText(lang.startupScope, { exact: true }).waitFor()
    assert.equal(await field('target').inputValue(), '')
    assert.ok(await field('save').isDisabled())
  }
  async function close() {
    await act(field('close'))
    await dialog.waitFor({ state: 'hidden' })
    await panel.locator('[data-action="mirror-startup"]:focus').waitFor()
  }
  async function preview(kind, name, states) {
    const option = field(kind).filter({ hasText: name })
    await act(field('target'), 'selectOption', await option.getAttribute('value'))
    const mode = kind === 'group' ? 'merged' : 'independent'
    await dialog.locator('[data-startup-layout="' + mode + '"]').waitFor()
    assert.deepEqual(await field('preview').evaluateAll(rows => rows.map(row => row.dataset.startupPreview)), states)
    assert.equal(await field('save').isEnabled(), states.every(state => state === 'ready'))
  }
  return { language, panel, dialog, row, session, field, discover, check, open, close, preview, status }
}

async function linkedRule(disk) {
  const main = await disk('main')
  const id = main.mirrorGroups[0].id
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(main.mirrorGroups, [{ ...group, id }])
  assert.ok(!Object.keys(main).some(key => /startup|^rule$/i.test(key)))
  assert.deepEqual(await disk('mirror-startup'), { rule: { enabled: true, groupId: id, ids: group.ids, layout: 'merged' } })
}

exports.drive = async context => {
  const { act, capture, disk, page } = context
  const { language, discover, panel, row, dialog, open, preview, close, field, status, check } = workspace(context)
  await language('en-US', 'light')
  await discover(phones)
  for (const i of phones.keys()) await act(row(i).getByRole('checkbox'), 'check')
  await act(panel.locator('[data-action="groups"]'))
  await act(dialog.getByRole('textbox'), 'fill', group.name)
  await act(dialog.getByRole('combobox'), 'selectOption', group.layout)
  await act(dialog.locator('[data-action="group-save"]'))
  await dialog.locator('[data-action="group-refresh"]:enabled').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual((await disk('main')).mirrorGroups, [group])
  await discover([pixel, { ...other, androidUsbSource: 'direct' }, ios])
  await open('off', [])
  await preview('group', group.name, ['ready', 'unauthorized', 'ready'])
  await capture('startup-group-blocked')
  await preview('device', pixel.name, ['ready'])
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await panel.locator('[data-action="mirror-startup"]:focus').waitFor()
  assert.deepEqual(await disk('mirror-startup'), {})
  await open('off', [])
  await preview('device', pixel.name, ['ready'])
  await act(field('save'))
  await status('next', ['ready'])
  await field('phase').and(page.locator(':focus')).waitFor()
  await capture('startup-single-saved')
  await close()
  await discover(phones)
  await check([])
  assert.deepEqual(await disk('mirror-startup'), { rule: singleRule })
}

async function single(context) {
  const { act, capture, disk } = context
  const { language, discover, check, open, close, session, field, status } = workspace(context)
  await language('zh-CN', 'dark')
  await open('waiting', ['missing'])
  await close()
  await discover([{ ...pixel, transientIdentity: true }])
  await open('waiting', ['transient'])
  await close()
  await discover([{ ...pixel, state: 'unauthorized' }])
  await open('waiting', ['unauthorized'])
  await capture('startup-waiting-authorization')
  await close()
  await check([])
  await discover([pixel])
  await discover([pixel])
  const auto = ['auto', pixel.key]
  await check([auto], [pixel])
  await open('attempted', ['started'])
  await capture('startup-single-running')
  await close()
  await act(session(pixel).locator('[data-action="stop"]'))
  await session(pixel).waitFor({ state: 'detached' })
  await discover([])
  await discover([pixel])
  await open('attempted', ['stopped'])
  await capture('startup-no-restart')
  await act(field('disable'))
  await status('disabled', ['ready'])
  await capture('startup-disabled')
  await close()
  await check([auto, ['stop', pixel.key]])
  assert.deepEqual(await disk('mirror-startup'), { rule: { ...singleRule, enabled: false } })
}

async function disabled(context) {
  const { act, capture, disk } = context
  const { discover, check, open, close, preview, field, status } = workspace(context)
  await discover(phones)
  await check([])
  await open('disabled', ['ready'])
  assert.equal(await field('disable').count(), 0)
  await preview('group', group.name, ['ready', 'ready', 'ready'])
  await capture('startup-group-preview')
  await act(field('save'))
  await status('next', ['ready', 'ready', 'ready'])
  await close()
  await discover(phones)
  await linkedRule(disk)
  await check([])
  await capture('startup-no-immediate-start')
}

async function partial(context) {
  const { capture, disk } = context
  const { language, discover, check, open, close } = workspace(context)
  await language('en-US', 'light')
  await discover([other, pixel])
  await open('waiting', ['ready', 'ready', 'missing'])
  await close()
  await discover([other, { ...ios, state: 'unauthorized' }, pixel])
  await open('waiting', ['ready', 'ready', 'unauthorized'])
  await capture('startup-waiting-group')
  await close()
  await check([])
  for (const result of ['unauthorized', 'wdaUnavailable']) {
    await context.app.evaluate((_, value) => { globalThis.simulatedTrust = value }, result)
    await discover(phones)
    await open('waiting', ['ready', 'ready', result])
    await capture('startup-ios-' + result)
    await close()
    await check([])
  }
  await context.app.evaluate(() => { globalThis.simulatedTrust = 'ready' })
  await discover([ios, other, pixel])
  await discover(phones)
  await check([...phones.map(device => ['auto', device.key]), ['layout', 'merged', [pixel.key, other.key]]],
    [pixel, other], 'merged')
  await capture('startup-partial-sessions')
  await open('attempted', ['started', 'started', 'failed'])
  await capture('startup-partial-failure')
  await close()
  await linkedRule(disk)
}

async function manual(context) {
  const { act, capture, disk } = context
  const { discover, check, open, close, row, session } = workspace(context)
  await discover([pixel, other])
  await act(row(0).locator('[data-action="start-device"]'))
  await session(pixel).waitFor()
  await discover([ios, other, pixel])
  await discover(phones)
  await check([['manual', pixel.key], ['auto', other.key], ['auto', ios.key], ['layout', 'merged', [other.key, ios.key]]],
    phones, 'merged')
  await open('attempted', ['occupied', 'started', 'started'])
  await capture('startup-manual-preserved')
  await close()
  await linkedRule(disk)
}

async function conflict(context) {
  const { act, page, capture, disk } = context
  const { language, discover, check, open, close, field, status } = workspace(context)
  await language('zh-CN', 'dark')
  const ambiguous = [{ ...pixel, ambiguousIdentity: true }, other, ios]
  await discover(ambiguous)
  await discover(ambiguous)
  await check([])
  await open('waiting', ['ambiguous', 'ready', 'ready'])
  await capture('startup-identity-conflict')
  await act(field('delete'))
  await page.locator('[data-confirm-cancel]:focus').waitFor()
  await capture('startup-confirm-delete')
  await page.keyboard.press('Escape')
  await field('delete').and(page.locator(':focus')).waitFor()
  await status('waiting', ['ambiguous', 'ready', 'ready'])
  await linkedRule(disk)
  await act(field('delete'))
  await act(page.locator('[data-confirm-accept]'))
  await status('off', [])
  assert.equal(await field('delete').count(), 0)
  await close()
  await check([])
  assert.deepEqual(await disk('mirror-startup'), { rule: null })
}

async function deleted(context) {
  const { capture, disk } = context
  const { discover, check, open, close, preview } = workspace(context)
  await discover(phones)
  await open('off', [])
  await preview('group', group.name, ['ready', 'ready', 'ready'])
  await capture('startup-deleted-group-intact')
  await close()
  await check([])
  assert.deepEqual(await disk('mirror-startup'), { rule: null })
}

exports.relaunches = { single, disabled, partial, manual, conflict, deleted }
