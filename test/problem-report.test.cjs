// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const load = require('./helpers/load-automation.cjs')
const { trimRewind } = load('src/renderer/lib/rewindBuffer.ts')

function fixture(writer) {
  const channels = new Map(), writes = [], sent = []
  const exported = []
  const sender = { mainFrame: {}, isDestroyed: () => false, send: (...args) => sent.push(args) }
  const event = { sender, senderFrame: sender.mainFrame }
  const owner = { mirrorHost: {} }
  const source = { connected: () => true, target: { key: 'private-id', name: 'owner' } }
  const dialog = { showSaveDialog: async () => ({ canceled: true }) }
  const env = { harmonyEnvironment: async () => ({ model: 'fixture' }) }
  const api = load('src/main/window/problemReport.ts', {
    '../lib/qualityExports': { rememberQualityExport: (...args) => exported.push(args) },
    './reportLogs': { registerReportLogs() {}, logsCurrent: () => true },
    electron: { ipcMain: { handle: (name, fn) => channels.set(name, fn) }, dialog, app: { getVersion: () => '1.2.3' } },
    'share/main/lib/window': { mirrorOwner: contents => contents === sender ? owner : undefined },
    'share/main/lib/writeFileAtomically': writer ?? { writeFileAtomically: (...args) => writes.push(args) },
    'common/util': { t: key => key },
    './screencast': { isCaptureDocument: () => true, reportSource: () => source },
    './nativeMirror': {}, '../lib/devices/ios': { IosMirror: class {} }, '../lib/reportEnvironment': env,
  })
  api.registerProblemReports()
  return { ...api, dialog, source, env, event, writes, sent, exported, owner, rewind: channels.get('setReportRewind'),
    read: channels.get('reportDetails'), save: channels.get('saveProblemReport') }
}

function clip() {
  // Header-only VP8 fixtures exercise both size and timecode widths.
  const frames = ['private-start', 'shown', 'shown'.repeat(100), 'private-end'].map((text, i) => ({
    ms: i * 350, vp8: Buffer.concat([Buffer.from([0, 0, 0, 0x9d, 1, 0x2a, 0x68, 1, 0x80, 2]), Buffer.from(text)]),
  }))
  return trimRewind({ frames, duration: 1150 }, 1, 2).webm
}

test('only the confirmed range reaches the offline video and cancellation writes nothing', async () => {
  const f = fixture()
  const token = f.rewind(f.event, true)
  const preview = { text: 'repro', rewind: { token, webm: clip() } }
  assert.equal(await f.save(f.event, preview), false)
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.exported, [])
  f.dialog.showSaveDialog = async () => ({ filePath: 'selected.html' })
  assert.equal(await f.save(f.event, { text: preview.text }), true)
  assert.deepEqual(f.exported, [['mirror', 'selected.html']])
  assert.doesNotMatch(f.writes[0][1], /<video|media-src|data:video/)
  assert.equal(await f.save(f.event, preview), true)
  const html = f.writes[1][1]
  assert.match(html, /default-src 'none'; img-src data:; media-src data:;/)
  assert.ok(!html.includes(token))
  const doc = new JSDOM(html).window.document
  const video = doc.querySelector('video[controls][muted]')
  assert.equal(doc.querySelector('audio,script'), null)
  assert.match(video.src, /^data:video\/webm;base64,/)
  const bytes = Buffer.from(video.src.split(',')[1], 'base64')
  assert.deepEqual(bytes, Buffer.from(preview.rewind.webm))
  assert.ok(bytes.includes('shown'))
  assert.ok(!bytes.includes('private-'))
})

test('a different document, connection or consent cannot authorize a saved rewind', async () => {
  const f = fixture()
  assert.throws(() => f.rewind({ ...f.event, senderFrame: {} }, true))
  f.source.connected = () => false
  assert.equal(f.rewind(f.event, true), undefined)
  f.source.connected = () => true
  const token = f.rewind(f.event, true)
  const preview = { text: 'repro', rewind: { token, webm: clip() } }
  const other = fixture()
  other.rewind(other.event, true)
  assert.equal(await other.save(other.event, preview), 'expired')
  f.dialog.showSaveDialog = async () => ({ filePath: 'ignored.html' })
  const saving = f.save(f.event, preview)
  f.source.connected = () => false
  assert.equal(await saving, 'expired')
  assert.deepEqual(f.sent, [['reportRewindStopped', token]])
  f.source.connected = () => true
  const next = f.rewind(f.event, true)
  assert.equal(await f.save(f.event, preview), 'expired')
  preview.rewind.token = next
  f.event.sender.mainFrame = {}
  f.event.senderFrame = f.event.sender.mainFrame
  assert.equal(await f.save(f.event, preview), 'expired')
  assert.deepEqual(f.writes, [])
})

test('the save boundary rejects oversize, malformed, altered or concatenated video before prompting', async () => {
  const f = fixture()
  let prompted = false
  f.dialog.showSaveDialog = async () => { prompted = true; return { filePath: 'invalid.html' } }
  const token = f.rewind(f.event, true)
  const bytes = Buffer.from(clip())
  const otherTrack = Buffer.from(bytes)
  otherTrack[otherTrack.indexOf('V_VP8')] = 65
  const badPacket = Buffer.from(bytes)
  badPacket[badPacket.indexOf('shown') - 10] = 1
  for (const webm of ['file:///video', [], new Uint8Array(17 * 1024 * 1024), bytes.subarray(0, -1),
    otherTrack, badPacket, Buffer.concat([bytes, bytes])]) {
    await assert.rejects(f.save(f.event, { text: 'repro', rewind: { token, webm } }))
  }
  assert.equal(prompted, false)
  assert.deepEqual(f.writes, [])
})

test('revoking consent during a slow write removes staging and never replaces the destination', async () => {
  const started = Promise.withResolvers(), finish = Promise.withResolvers()
  const calls = []
  const writer = load('src/share/main/lib/writeFileAtomically.ts', {
    'node:fs/promises': {
      mkdtemp: async () => 'staging',
      writeFile: async (_, __, { signal }) => { started.resolve(signal); await finish.promise },
      rename: async () => calls.push('rename'),
      rm: async path => calls.push('remove ' + path),
    },
  })
  const f = fixture(writer)
  f.dialog.showSaveDialog = async () => ({ filePath: 'selected.html' })
  const token = f.rewind(f.event, true)
  const saving = f.save(f.event, { text: 'repro', rewind: { token, webm: clip() } })
  const signal = await started.promise
  f.rewind(f.event, false)
  assert.ok(signal.aborted)
  finish.resolve()
  assert.equal(await saving, 'expired')
  assert.deepEqual(calls, ['remove staging'])
  assert.deepEqual(f.exported, [])
})

test('a failed problem report write neither exposes the destination nor registers an export', async () => {
  const f = fixture({ writeFileAtomically: async path => { throw Error('Access denied: ' + path) } })
  f.dialog.showSaveDialog = async () => ({ filePath: 'private-report.html' })
  await assert.rejects(f.save(f.event, { text: 'private text' }), { message: 'Problem report save failed' })
  assert.deepEqual(f.exported, [])
})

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
