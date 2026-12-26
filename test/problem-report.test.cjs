// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  const channels = new Map(), writes = []
  const sender = { mainFrame: {} }
  const event = { sender, senderFrame: sender.mainFrame }
  const owner = { mirrorHost: {} }
  const source = { connected: () => true, target: { key: 'private-id', name: 'owner' } }
  const dialog = { showSaveDialog: async () => ({ canceled: true }) }
  const env = { harmonyEnvironment: async () => ({ model: 'fixture' }) }
  const api = load('src/main/window/problemReport.ts', {
    './reportLogs': { registerReportLogs() {}, logsCurrent: () => true },
    electron: { ipcMain: { handle: (name, fn) => channels.set(name, fn) }, dialog, app: { getVersion: () => '1.2.3' } },
    'share/main/lib/window': { mirrorOwner: contents => contents === sender ? owner : undefined },
    'share/main/lib/writeFileAtomically': { writeFileAtomically: (...args) => writes.push(args) },
    'common/util': { t: key => key },
    './screencast': { isCaptureDocument: () => true, reportSource: () => source },
    './nativeMirror': {}, '../lib/devices/ios': { IosMirror: class {} }, '../lib/reportEnvironment': env,
  })
  api.registerProblemReports()
  return { ...api, dialog, source, env, event, writes, owner, read: channels.get('reportDetails'), save: channels.get('saveProblemReport') }
}

test('problem draft drops late metadata on disconnect and excludes the target and personal name', async () => {
  const f = fixture()
  assert.deepEqual(await f.read(f.event), { model: 'fixture', client: '1.2.3', disconnected: false })
  const gate = Promise.withResolvers()
  f.env.harmonyEnvironment = () => gate.promise
  const pending = f.read(f.event)
  f.source.connected = () => false
  gate.resolve({ model: 'expired' })
  assert.deepEqual(await pending, { client: '1.2.3', disconnected: true })
})

test('problem export keeps only the visible preview, validates sender and image, and honors cancel and document replacement', async () => {
  const f = fixture()
  const preview = { text: 'test </pre><script>alert(1)</script> & 测试\nline', removed: 'private-id' }
  await assert.rejects(f.save({ ...f.event, senderFrame: {} }, preview))
  await assert.rejects(f.save(f.event, { ...preview, screenshot: 'https://example.invalid/' }))
  assert.equal(await f.save(f.event, preview), false)
  assert.deepEqual(f.writes, [])
  f.dialog.showSaveDialog = async parent => {
    assert.equal(parent, f.owner.mirrorHost)
    return { filePath: 'selected.html' }
  }
  assert.equal(await f.save(f.event, preview), true)
  const [[file, html]] = f.writes
  assert.equal(file, 'selected.html')
  const doc = new JSDOM(html).window.document
  assert.equal(doc.querySelector('pre').textContent, preview.text)
  assert.equal(doc.querySelector('img,script'), null)
  assert.ok(!html.includes('private-id'))
  const pending = f.save(f.event, preview)
  f.event.sender.mainFrame = {}
  assert.equal(await pending, false)
  assert.equal(f.writes.length, 1)
})

test('only report metadata crosses the platform adapter boundary', async () => {
  const env = load('src/main/lib/reportEnvironment.ts', {
    './devices/androidShell': { readAndroidShellOutput: async (_, command) => ({
      'getprop ro.product.model': 'Alpha', 'getprop ro.build.version.release': '16',
      'dumpsys package app.test': 'versionName=2.1\nprivate account',
    })[command] },
    './devices/androidInspection': { foregroundProcesses: async () => ({ name: 'app.test', pids: [1] }) },
    './devices/ios-usbmux': { getIosOverview: async target => ({ model: 'Beta', osVersion: 'iOS 18', name: 'owner', udid: 'private', serialNum: target.serialNum }) },
    './hdc/base': { bindHdcRoute: () => ({ assertCurrent() {}, shell: async () => '{}' }) },
    './hdc/foregroundBundle': { readForegroundBundle: async () => ({ name: 'org.sample' }) },
    './hdc/bundle': { parseBundleDump: () => ({ app: { versionName: '2.3' } }) },
  })
  const signal = new AbortController().signal
  assert.deepEqual(await env.androidEnvironment({ key: 'android:fixture' }, {}, signal),
    { os: 'Android 16', model: 'Alpha', application: 'app.test', version: '2.1' })
  assert.deepEqual(await env.iosEnvironment({}, { request: async () => ({ value: { bundleId: 'org.test', args: ['secret'] } }) }, signal),
    { os: 'iOS 18', model: 'Beta', application: 'org.test' })
  assert.deepEqual(await env.harmonyEnvironment({ key: 'private', model: 'Gamma', ohosVersion: '6.0' }, signal),
    { os: '6.0', model: 'Gamma', application: 'org.sample', version: '2.3' })
  assert.equal((await env.androidEnvironment({ connectionId: 'ALPHA' }, {}, signal)).model, undefined)
  assert.deepEqual(await env.iosEnvironment({ serialNum: 'Beta' }, {
    request: async () => ({ value: { bundleId: 'private', version: 'BETA' } }),
  }, signal), { os: 'iOS 18' })
  assert.equal((await env.harmonyEnvironment({ key: 'fixture-id', model: 'model-fixture-id' }, signal)).model, undefined)
})
