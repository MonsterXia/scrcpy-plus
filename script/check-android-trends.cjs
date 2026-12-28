// SPDX-License-Identifier: MIT
// node script/check-android-trends.cjs [--compare|--lab|--network|--workflow|--harmony] after building main, preload and renderer. No device I/O.
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs/promises')
const { createServer } = require('node:net')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')
const pkg = require('../package.json')
const root = path.resolve(__dirname, '..')
const device = { key: 'android:trend', name: 'Pixel fixture', platform: 'android', transport: 'usb',
  state: 'ready', connectionGeneration: 1 }
const harmonyDevice = { key: 'HARMONY-TREND-FIXTURE', name: 'Harmony fixture', platform: 'harmony',
  transport: 'usb', state: 'ready', connectionGeneration: 5 }
const labTargets = [
  { key: 'android:one', name: 'Pixel One', platform: 'android', androidAttachment: 1 },
  { key: 'android:two', name: 'Pixel Two', platform: 'android', androidAttachment: 2 },
  { key: 'ios:fixture', name: 'iPhone fixture', platform: 'ios' },
].map(target => ({ ...target, transport: 'usb', state: 'ready' }))
const workflowScript = { version: 1, steps: [{ action: 'pause', ms: 2000 }, { action: 'assert_text', text: 'Ready' }] }

// Simulate only the desktop workflow response. The runner and sampler are
// exercised separately in test/automation-workflow-performance.test.cjs.
function workflowResult({ devices, performance }) {
  const start = Date.now() - 4200
  const results = devices.map(device => {
    const passed = device !== 'android:one'
    return { device, passed, skipped: 0, elapsedMs: 4200, steps: [
      { index: 1, action: 'pause', ok: true, elapsedMs: 2000 },
      { index: 2, action: 'assert_text', ok: passed, elapsedMs: 2200, ...(!passed && { code: 'ASSERTION_FAILED' }) },
    ] }
  })
  return {
    report: { passed: false, total: 2, succeeded: 1, elapsedMs: 4200, results },
    runInfo: { id: 7, eligible: [] },
    performance: performance.map(({ device, bundle }) => ({
      device, bundle, runId: 7,
      steps: [
        { index: 1, start, end: start + 2000, state: 'ok' },
        { index: 2, start: start + 2000, end: start + 4200, state: 'failed' },
      ],
      samples: [
        { time: start, end: start + 100, sample: sample(10, 100, 8, 10) },
        { time: start + 2000, end: start + 2100, sample: sample(12, 200, 16, 130) },
        { time: start + 4000, end: start + 4100, sample: { state: 'unavailable' } },
      ],
    })),
  }
}

function labReads() {
  globalThis.labInventory = labTargets
  const audit = globalThis.labAudit = { handles: [], unexpected: [] }
  function unexpected(channel) {
    audit.unexpected.push(channel)
    throw Error('Unexpected device operation: ' + channel)
  }
  const reads = {
    getDevices: () => ({ targets: globalThis.labInventory, errors: [] }),
    getMirrorSessions: () => [],
    getMirrorLayout: () => 'independent',
    'android:lab'(_, { command, key, attachment, id }) {
      let handle = audit.handles.find(item => item.id === id)
      if (command === 'stop') {
        if (!handle) return unexpected('stop without read')
        handle.stopped = true
        return { sample: { state: 'unavailable' } }
      }
      const device = globalThis.labInventory.find(target => target.key === key)
      if (command !== 'read' || typeof id !== 'string' || !id || !key.startsWith('android:')) return unexpected('invalid read')
      // A timer can fire between removing a fixture and refreshing discovery.
      if (handle && !handle.stopped && !device) return { sample: { state: 'changed' } }
      if (device?.androidAttachment !== attachment) return unexpected('wrong attachment')
      if (!handle) {
        handle = { id, key, attachment, count: 0, stopped: false }
        audit.handles.push(handle)
      }
      if (handle.stopped || handle.key !== key || handle.attachment !== attachment) return unexpected('stale read')
      const n = ++handle.count
      const bundle = 'org.example.' + key.split(':')[1]
      if (globalThis.labDenied === key) return { bundle: globalThis.labReplacement ?? bundle, sample: { state: 'unavailable' } }
      return {
        bundle, target: { name: bundle, pid: 71, uid: '10100', user: '0', generation: attachment + 100 },
        sample: sample(2 * n, 50 * n * attachment, 128 / (2 ** (attachment - 1)), 20 * n * attachment),
      }
    },
  }
  for (const channel of ['showScreencast', 'openIosMirror', 'nativeMirrorOpen', 'nativeMirrorInput', 'syncTap',
    'inputKey', 'installMirrorApk', 'android:beginInstall', 'android:installBundle', 'android:selectTools',
    'android:sampleProcess', 'ios:workspace', 'phoneWorkflow', 'restoreMirrorGroup']) {
    reads[channel] = () => unexpected(channel)
  }
  if (process.env.PLUS_TREND_SCENE === 'workflow') {
    reads.phoneWorkflow = (_, value) => {
      if (value.command === 'status') return {}
      if (value.command !== 'run' || audit.run) return unexpected(value.command)
      if (audit.handles.some(handle => !handle.stopped)) return unexpected('preview still active')
      audit.run = value
      return workflowResult(value)
    }
  }
  return reads
}

function harmonyReads() {
  const { key, connectionGeneration: generation } = harmonyDevice
  const scope = { platform: 'harmony', connectionGeneration: generation }
  const rows = ['org.example.trend', 'org.example.other'].map((name, i) => ({
    name, pid: String(71 + i), user: String(20100 + i), res: '8M', '%cpu': '1', 'time+': '0:01', args: name,
  }))
  const audit = globalThis.harmonyAudit = { reads: [], cancelled: [], pending: null, unexpected: [] }
  const requests = new Set()
  let pending
  return {
    getDevices: () => ({ targets: [harmonyDevice], errors: [] }),
    getDeviceOverview: () => ({ name: harmonyDevice.name, osVersion: 'Harmony fixture' }),
    getMirrorSessions: () => [],
    getMirrorLayout: () => 'independent',
    getBundles(_, device, system, query) {
      assert.equal(device, key)
      assert.equal(query.connectionGeneration, generation)
      return { names: rows.map(row => row.name), scope }
    },
    getProcesses(_, device, query) {
      assert.equal(device, key)
      assert.equal(query.connectionGeneration, generation)
      return { rows, scope }
    },
    sampleHarmonyProcess(_, device, request, target) {
      assert.equal(device, key)
      if (target === undefined) {
        assert.equal(request, pending?.request)
        audit.cancelled.push(audit.pending)
        audit.pending = null
        // A late, valid-looking reply must never become a new peak.
        pending.resolve({ state: 'ok', uid: pending.uid, start: '123', rssKiB: 1024 * 1024 })
        pending = undefined
        return
      }
      assert.ok(typeof request === 'string' && request && !requests.has(request))
      requests.add(request)
      assert.equal(pending, undefined)
      const { name, pid, user } = rows.find(row => Number(row.pid) === target.pid)
      assert.deepEqual(target, { generation, pid: Number(pid), name, bundle: name })
      audit.reads.push(target.pid)
      if (globalThis.samples.length) return globalThis.samples.shift()
      // An empty fixture queue deliberately leaves the read in flight.
      audit.pending = target.pid
      return new Promise(resolve => { pending = { request, resolve, uid: user } })
    },
  }
}

function boot() {
  const { app, ipcMain } = require('electron')
  assert.equal(process.env.SCRCPY_PLUS_PROFILE, path.join(app.getAppPath(), 'profile'))
  assert.ok(Number(process.env.OHOS_HDC_SERVER_PORT) > 0)
  const name = 'org.example.trend'
  const row = { name, pid: '71', uid: '10100', user: 'u0_a100', bundleName: name }
  const network = process.env.PLUS_TREND_SCENE === 'network'
  const second = { name: 'org.example.other', pid: '72', uid: '10101', user: 'u0_a101', bundleName: 'org.example.other' }
  const scope = { platform: 'android', androidUserId: '0', connectionGeneration: 1 }
  globalThis.samples = []
  const harmony = process.env.PLUS_TREND_SCENE === 'harmony'
  const reads = harmony ? harmonyReads() : ['lab', 'workflow'].includes(process.env.PLUS_TREND_SCENE) ? labReads() : {
    getDevices: () => ({ targets: [device], errors: [] }),
    getDeviceOverview: () => ({ name: device.name, osVersion: 'Android 16' }),
    'android:selectTools': (_, key) => key === device.key ? device.connectionGeneration : undefined,
    'android:getProcesses': () => ({ rows: network ? [row, second] : [row], scope }),
    'android:sampleProcess'(_, key, request, target) {
      if (!target) return // Cancel an outstanding read.
      assert.equal(key, device.key)
      const selected = network && target.pid === 72 ? second : row
      assert.deepEqual(target, { generation: 1, user: '0', uid: selected.uid, pid: Number(selected.pid),
        name: selected.name, ...(network && { network: true }) })
      return globalThis.samples.shift() ?? { state: 'unavailable' }
    },
  }
  const register = ipcMain.handle.bind(ipcMain)
  const local = new Set(['getLanguage', 'getTheme', 'isCustomTitlebar', 'getMainStore', 'setMainStore',
    'request-application-menu', 'window-event:is-maximized', 'theme-config:get', 'update-window-controls',
    'getSettingsStore', 'setSettingsStore', 'getMemStore', 'setMemStore', 'getScreencastStore',
    'getUpdateState', 'getOpenFile', 'listDeviceFileRecoveries', 'resolveResources'])
  ipcMain.handle = (id, handler) => {
    if (!harmony || local.has(id)) return register(id, Object.hasOwn(reads, id) ? reads[id] : handler)
    return register(id, (...args) => {
      try {
        if (!Object.hasOwn(reads, id)) throw Error('Unexpected IPC: ' + id)
        return reads[id](...args)
      } catch (error) {
        globalThis.harmonyAudit.unexpected.push(id + ': ' + error.message)
        throw error
      }
    })
  }
  // The 60 s background renewal runs outside the discovery IPC boundary.
  setTimeout(() => app.exit(124), 45000).unref()
  require(path.join(root, pkg.main))
}

// The application tracks HDC independently of the simulated inventory.
function emptyHdc(report) {
  const sockets = new Set()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    const send = body => {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(body.length)
      socket.write(Buffer.concat([size, body]))
    }
    const hello = Buffer.alloc(16)
    hello.write('OHOS HDC')
    send(hello)
    let pending = Buffer.alloc(0), first = true
    socket.on('data', bytes => {
      pending = Buffer.concat([pending, bytes])
      while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
        const end = 4 + pending.readUInt32BE(0)
        const command = pending.subarray(4, end).toString()
        pending = pending.subarray(end)
        if (first) first = false
        else if (command === 'list targets') {
          report.hdcPolls++
          send(Buffer.from('[Empty]'))
        } else if (command !== 'alive') report.unexpectedHdcCommands++
      }
    })
  })
  return { server, async close() {
    const closed = server.listening && once(server, 'close')
    server.close()
    for (const socket of sockets) socket.destroy()
    await closed
  } }
}

function sample(uptime, ticks, mib, count, start = '123') {
  return { state: 'ok', start, uptime, hz: 100, ticks, rss: mib * 1024,
    draws: { stream: 'fixture', at: uptime * 1000, count } }
}

async function comparison({ page, profile, capture, restored }) {
  const opener = page.locator('#panel-process[aria-hidden="false"] [data-action="performance-comparison"]')
  const dialog = page.getByRole('dialog')
  const baseline = dialog.locator('select[name="baseline"]')
  const candidate = dialog.locator('select[name="candidate"]')
  const action = name => dialog.locator('[data-action="summary-' + name + '"]')
  const versions = ['fixture-v1', 'fixture-v2']
  async function checkSaved(expected) {
    const data = JSON.parse(await fs.readFile(path.join(profile, 'data/main.json'), 'utf8'))
    const saved = data.performanceSummaries ?? []
    assert.deepEqual(saved.map(item => item.version).sort(), expected)
    for (const summary of saved) {
      assert.equal(summary.count, 3)
      assert.equal(summary.metrics.cpu.n, 2)
      assert.equal(summary.metrics.cpu.mean, 62.5)
      assert.equal(summary.metrics.cpu.peak, 125)
    }
    assert.doesNotMatch(JSON.stringify(saved), /"(?:samples|points|ticks|draws|uptime|uid|pid|stream|deviceKey)":/)
  }
  await checkSaved(restored ? [versions[1]] : [])
  await opener.click()
  if (restored) {
    await baseline.locator('option').filter({ hasText: versions[1] }).waitFor({ state: 'attached' })
    assert.ok(!(await baseline.textContent()).includes(versions[0]))
    await capture('restored', dialog)
  } else {
    for (const version of versions) {
      await action('new').click()
      await dialog.locator('input[name="version"]').fill(version)
      await dialog.locator('input[name="model"]').fill('Pixel fixture')
      await dialog.locator('input[name="scenario"]').fill('Open the project list')
      await dialog.locator('input[name="recent"]').fill('3')
      if (version === versions[0]) await capture('form', dialog)
      await action('save').click()
      await baseline.locator('option').filter({ hasText: version }).waitFor({ state: 'attached' })
    }
    await checkSaved(versions)
    assert.ok((await baseline.locator('option:checked').textContent()).includes(versions[0]))
    assert.ok((await candidate.locator('option:checked').textContent()).includes(versions[1]))
    const cpu = dialog.locator('[data-summary-metric="cpu"]')
    assert.deepEqual(await cpu.locator('strong').allTextContents(), ['62.5 · 2', '62.5 · 2'])
    assert.equal(await cpu.locator('[data-delta] b').innerText(), '0.0')
    await cpu.scrollIntoViewIfNeeded()
    await capture('comparison', dialog)
    const confirm = page.getByRole('alertdialog')
    await action('delete').click()
    await confirm.locator('[data-confirm-cancel]:focus').waitFor()
    await page.keyboard.press('Tab')
    assert.ok(await confirm.evaluate(node => node.contains(document.activeElement)))
    await page.keyboard.press('Escape')
    await confirm.waitFor({ state: 'hidden' })
    await dialog.locator('[data-action="summary-delete"]:focus').waitFor()
    await action('delete').click()
    assert.ok((await confirm.innerText()).includes(versions[0]))
    await capture('confirm', confirm)
    await confirm.locator('[data-confirm-cancel]').click()
    await checkSaved(versions)
    await action('delete').click()
    await confirm.locator('[data-confirm-accept]').click()
    await baseline.locator('option:checked').filter({ hasText: versions[1] }).waitFor({ state: 'attached' })
    await checkSaved([versions[1]])
    await capture('deleted', dialog)
  }
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await opener.evaluate(node => node === document.activeElement))
}

async function lab({ app, page, report, capture, t }) {
  const [one, two, ios] = labTargets
  const opener = page.locator('#panel-devices[aria-hidden="false"] [data-action="lab"]')
  const dialog = page.getByRole('dialog', { name: t.labTitle })
  const action = name => dialog.locator('[data-action="lab-' + name + '"]')
  const choice = target => dialog.locator('input[data-lab-choice="' + target.key + '"]')
  const column = (target, state) => dialog.locator('[data-lab-column="' + target.key + '"]' +
    (state ? '[data-state="' + state + '"]' : ''))
  async function refresh(targets) {
    await app.evaluate((_, inventory) => { globalThis.labInventory = inventory }, targets)
    await action('refresh').click()
  }
  async function readings(target, cpu, memory, fps) {
    const cell = column(target, 'running')
    await cell.locator('svg[data-metric="cpu"] path[d*="L"]').first().waitFor({ state: 'attached', timeout: 12000 })
    assert.ok((await cell.innerText()).includes('org.example.' + target.key.split(':')[1]))
    assert.equal(await cell.locator('svg[data-metric]').count(), 3)
    assert.deepEqual(await cell.locator('[data-reading]').allTextContents(), [cpu, memory, fps].map(n => n.toFixed(1)))
  }
  async function audit(active) {
    const { handles, unexpected } = await app.evaluate(() => globalThis.labAudit)
    assert.deepEqual(unexpected, [])
    assert.deepEqual(handles.filter(h => !h.stopped).map(h => h.attachment).sort(), active)
    return handles
  }
  let previous = 0
  async function continuing() {
    await page.waitForFunction(count =>
      Number(document.querySelector('[data-lab-column="android:two"][data-state="running"]')?.dataset.labCount) > count,
    previous)
    await readings(two, 50, 64, 20)
    previous = Number(await column(two).getAttribute('data-lab-count'))
  }
  await page.locator('[data-device-row="android:one"]').waitFor()
  await opener.click()
  await dialog.waitFor()
  assert.equal(await dialog.locator('[data-lab-choice]:checked').count(), 0)
  await choice(one).check()
  assert.ok(await action('start').isDisabled())
  await choice(two).check()
  await choice(ios).check()
  await audit([])
  await capture('selection', dialog)
  await action('start').click()
  await column(ios, 'unsupported').waitFor()
  assert.ok((await column(ios).innerText()).includes(t.labUnsupported))
  assert.equal(await dialog.locator('[data-lab-column]').count(), 3)
  assert.equal(await column(ios).locator('[data-trends]').count(), 0)
  await readings(one, 25, 128, 10)
  await continuing()
  await audit([1, 2])
  await capture('parallel', dialog)
  await refresh([two, ios])
  await column(one, 'offline').waitFor()
  await continuing()
  await audit([2])
  await capture('offline', dialog)
  await refresh([{ ...one, androidAttachment: 3 }, two, ios])
  await readings(one, 75, 32, 30)
  assert.ok((await column(one).locator('[data-peak="memory"]').textContent()).includes('32.0'))
  await continuing()
  await audit([2, 3])
  await capture('reconnected', dialog)
  await app.evaluate((_, key) => { globalThis.labDenied = key }, one.key)
  await column(one, 'error').waitFor()
  assert.ok((await column(one).innerText()).includes('org.example.one'))
  assert.deepEqual(await column(one).locator('[data-reading]').allTextContents(), ['—', '—', '—'])
  assert.ok((await column(one).locator('[data-peak="memory"]').textContent()).includes('32.0'))
  await continuing()
  await capture('permission', dialog)
  await app.evaluate(() => { globalThis.labReplacement = 'org.example.replacement' })
  await column(one, 'error').getByText('org.example.replacement', { exact: false }).waitFor()
  for (const peak of await column(one).locator('[data-peak]').allTextContents()) assert.ok(peak.includes('—'))
  await continuing()
  await capture('replacement', dialog)
  await column(one).locator('[data-action="lab-stop"]').click()
  await column(one, 'stopped').waitFor()
  await continuing()
  await audit([2])
  await capture('stopped', dialog)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await opener.evaluate(node => document.activeElement === node))
  const handles = await audit([])
  assert.deepEqual(handles.map(h => h.attachment).sort(), [1, 2, 3])
  assert.equal(await page.locator('[data-session-row]').count(), 0)
  report.handles = handles
}

async function workflow({ app, page, report, capture, t }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const action = name => flow.locator('[data-action="flow-' + name + '"]')
  await panel.locator('[data-device-row="android:one"] input').check()
  await panel.locator('[data-action="automation"]').click()
  await flow.locator('[data-flow-device="android:two"]').check()
  await action('json').click()
  await flow.locator('[data-flow="json"]').fill(JSON.stringify(workflowScript))
  await action('apply').click()
  assert.deepEqual(await app.evaluate(() => globalThis.labAudit.handles), [])
  await action('sample-apps').click()
  for (const name of ['one', 'two']) {
    const option = flow.locator('label').filter({ has: page.locator('[data-flow-sample="android:' + name + '"]') })
    assert.ok((await option.innerText()).includes('org.example.' + name))
  }
  assert.equal(await flow.locator('[data-flow-sample]:checked').count(), 0)
  await flow.locator('[data-flow-sample="android:one"]').check()
  await capture('selection', flow)
  await action('run').click()
  const timeline = flow.locator('[data-flow-timeline="android:one"]')
  const step = index => timeline.locator('[data-flow-step="' + index + '"]')
  const chart = timeline.locator('[data-trends]')
  const memory = chart.locator('[data-reading="memory"]')
  await chart.waitFor()
  assert.equal(await flow.locator('[data-flow-timeline]').count(), 1)
  assert.equal(await flow.locator('[data-result="fail"]').count(), 1)
  assert.equal(await flow.locator('[data-result="pass"]').count(), 1)
  assert.equal(await step(2).getAttribute('aria-pressed'), 'true')
  assert.equal(await memory.innerText(), '—')
  assert.ok((await chart.innerText()).includes(t.processSampleUnavailable))
  await timeline.scrollIntoViewIfNeeded()
  await capture('failure', timeline)
  await step(1).click()
  assert.equal(await step(1).getAttribute('aria-pressed'), 'true')
  assert.equal(await memory.innerText(), '16.0')
  await capture('near-step', timeline)
  await chart.getByRole('slider', { name: t.processSampleCursor }).press('Home')
  assert.equal(await memory.innerText(), '8.0')
  await step(2).click()
  assert.equal(await memory.innerText(), '—')
  const { run, handles, unexpected } = await app.evaluate(() => globalThis.labAudit)
  assert.deepEqual(unexpected, [])
  assert.deepEqual(handles.map(h => [h.key, h.count, h.stopped]).sort(),
    [['android:one', 1, true], ['android:two', 1, true]])
  assert.deepEqual(run.devices, ['android:one', 'android:two'])
  assert.deepEqual(run.script, workflowScript)
  assert.deepEqual(run.performance, [{
    device: 'android:one', attachment: 1, bundle: 'org.example.one', start: '123',
    target: { name: 'org.example.one', pid: 71, uid: '10100', user: '0', generation: 101 },
  }])
  report.handles = handles
  report.sampled = run.performance.map(item => item.device)
}

async function harmony({ app, page, panel, report, capture, button, feed, t }) {
  const select = pid => page.locator('[data-process-pid="' + pid + '"]').press('Enter')
  const memory = panel.locator('[data-reading="memory"]')
  const peak = panel.locator('[data-peak="memory"]')
  const point = (mib, uid = '20100', start = '123') => ({ state: 'ok', uid, start, rssKiB: mib * 1024 })
  const waitPoint = state => panel.locator('[data-point="' + state + '"]').first().waitFor({ state: 'attached' })
  async function checkMemory(reading, high) {
    assert.equal(await memory.textContent(), reading)
    assert.equal(await peak.textContent(), t.processSamplePeak.replace('{{value}}', high))
  }
  async function pending(pid) {
    const deadline = Date.now() + 8000
    do {
      report.audit = await app.evaluate(() => globalThis.harmonyAudit)
      assert.deepEqual(report.audit.unexpected, [])
      if (report.audit.pending === pid) return
      await new Promise(resolve => setTimeout(resolve, 50))
    } while (Date.now() < deadline)
    assert.fail('Expected pending PID ' + pid + ', got ' + JSON.stringify(report.audit))
  }
  await panel.waitFor()
  assert.ok(await button('processSampleStart').isDisabled())
  await select(71)
  await feed([point(64), point(32)])
  await button('processSampleStart').click()
  await pending(71)
  assert.equal(await panel.getAttribute('data-sampling'), 'running')
  assert.ok(await panel.locator('svg[data-metric="memory"] path[d*="L"]').count())
  await checkMemory('32.0', '64.0')
  await capture('running')
  await button('pause').click()
  await waitPoint('paused')
  await pending(null)
  assert.equal(await panel.getAttribute('data-sampling'), 'paused')
  await checkMemory('—', '64.0')
  await capture('paused')
  await feed([point(16)])
  await button('resume').click()
  await memory.filter({ hasText: '16.0' }).waitFor()
  await pending(71)
  await button('processSampleStop').click()
  await pending(null)
  assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
  await checkMemory('16.0', '64.0')
  await capture('stopped')

  await button('processSampleStart').click()
  await pending(71)
  await select(72)
  await pending(null)
  await button('processSampleStart').waitFor()
  await feed([point(8, '20101'), { state: 'denied' }])
  await button('processSampleStart').click()
  await memory.filter({ hasText: '8.0' }).waitFor()
  assert.equal(await panel.locator('[data-point]').count(), 1)
  await checkMemory('8.0', '8.0')
  await capture('switch')
  await waitPoint('denied')
  assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
  await checkMemory('—', '8.0')
  await capture('permission')
  await feed([point(8, '20101'), point(128, '20101', '456')])
  await button('processSampleStart').click()
  await waitPoint('changed')
  assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
  await checkMemory('—', '8.0')
  await capture('pid-reused')

  await button('processSampleStart').click()
  await pending(72)
  await page.locator('[data-navigation="devices"]').click()
  await panel.waitFor({ state: 'hidden' })
  await pending(null)
  assert.deepEqual(report.audit.cancelled, [71, 71, 71, 72])
}

async function drive({ app, page, language, evidence, report, phase, profile }) {
  const t = require('../src/common/langs/' + language + '.json')
  const panel = page.locator('#panel-process[aria-hidden="false"] [data-sampling]' +
    (phase === 'harmony' ? '[data-harmony-performance]' : ''))
  const trends = panel.locator('[data-trends]')
  const cursor = trends.getByRole('slider', { name: t.processSampleCursor })
  const button = key => panel.getByRole('button', { name: t[key], exact: true })
  const feed = samples => app.evaluate((_, data) => { globalThis.samples = data }, samples)
  async function values(attribute, expected) {
    for (const [i, metric] of ['cpu', 'memory', 'fps'].entries()) {
      const value = expected[i] === undefined ? '—' : expected[i].toFixed(1)
      assert.equal(await trends.locator('[data-' + attribute + '="' + metric + '"]').textContent(),
        attribute === 'peak' ? t.processSamplePeak.replace('{{value}}', value) : value)
    }
  }
  async function capture(stage, surface = panel) {
    const prefix = path.join(evidence, language + '-' + stage)
    await surface.waitFor()
    await page.screenshot({ path: prefix + '.png' })
    const snapshot = await surface.ariaSnapshot()
    if (surface === panel && phase !== 'harmony') assert.ok(snapshot.includes(t.processSampleTitle))
    else {
      assert.ok(snapshot.trim())
      assert.ok(await surface.evaluate(node => node.scrollWidth <= node.clientWidth + 1 &&
        [...node.querySelectorAll(':scope > footer > button')].every(button => {
          const rect = button.getBoundingClientRect()
          return rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight
        })))
    }
    await fs.writeFile(prefix + '.aria.txt', snapshot)
    if (phase === 'harmony') {
      assert.ok(snapshot.includes(t.processSampleRss))
      report.steps.push({ stage, mode: await panel.getAttribute('data-sampling'),
        points: await panel.locator('[data-point]').evaluateAll(nodes => nodes.map(node => node.dataset.point)),
        memory: await panel.locator('[data-reading="memory"]').textContent(),
        peak: await panel.locator('[data-peak="memory"]').textContent() })
    } else if (phase === 'workflow') {
      report.steps.push({ stage, active: await surface.locator('[data-flow-step][aria-pressed="true"]').allTextContents(),
        readings: await surface.locator('[data-reading]').allTextContents() })
    } else if (phase === 'lab') {
      const columns = await surface.locator('[data-lab-column]').evaluateAll(nodes => nodes.map(node => ({
        key: node.dataset.labColumn, state: node.dataset.state, points: Number(node.dataset.labCount),
      })))
      report.steps.push({ stage, columns })
    } else report.steps.push({ stage, mode: await panel.getAttribute('data-sampling'), points: await panel.locator('[data-point]').count() })
  }
  if (phase === 'lab') return lab({ app, page, report, capture, t })
  if (phase === 'workflow') return workflow({ app, page, report, capture, t })
  if (phase === 'restore') {
    await page.locator('[data-navigation="process"][aria-current="page"]').waitFor()
    await panel.waitFor()
    assert.equal(await panel.locator('[data-point]').count(), 0)
    return comparison({ page, profile, capture, restored: true })
  }
  const selected = phase === 'harmony' ? harmonyDevice : device
  await page.locator('[data-device-row="' + selected.key + '"]').waitFor()
  await page.locator('[data-navigation="overview"]').click()
  await page.locator('#workspace-device').selectOption(selected.key)
  await page.locator('[data-navigation="process"]').click()
  await page.locator('[data-process-pid="71"]').waitFor()
  if (phase === 'harmony') return harmony({ app, page, panel, report, capture, button, feed, t })
  assert.ok(await button('processSampleStart').isDisabled())
  await page.locator('[data-process-pid="71"]').press('Enter')
  const option = panel.getByRole('checkbox', { name: t.processNetworkOption })
  assert.ok(!await option.isChecked())
  if (phase === 'network') {
    const point = (time, rx, tx, uid = '10100') => ({ ...sample(time, 50 * time, 16, time),
      network: { state: 'ok', uid, rx, tx } })
    const status = trends.locator('[data-network-status]')
    const rate = metric => trends.locator('[data-reading="' + metric + '"]')
    await option.check()
    await feed([point(10, 400, 10), point(12, 2400, 510), point(14, 2400, 710),
      point(16, 10, 10), { ...sample(18, 900, 16, 18), network: { state: 'denied' } }])
    await button('processSampleStart').click()
    assert.ok(await option.isDisabled())
    await trends.locator('[data-network-status="denied"]').waitFor({ timeout: 15000 })
    assert.equal(await status.innerText(), t.processNetworkDenied)
    assert.ok((await panel.locator('[data-network-scope]').innerText()).includes('10100'))
    assert.ok(await trends.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await capture('permission')
    await cursor.press('Home')
    assert.equal(await status.innerText(), t.processNetworkBaseline)
    await cursor.press('ArrowRight')
    assert.equal(await rate('rxRate').textContent(), '1000.0')
    assert.equal(await rate('txRate').textContent(), '250.0')
    assert.equal(await status.innerText(), t.processNetworkDelta.replace('{{rx}}', '2000').replace('{{tx}}', '500'))
    for (const metric of ['rxRate', 'txRate'])
      assert.match(await trends.locator('[data-metric="' + metric + '"] path').first().getAttribute('d'), /L/)
    await capture('delta')
    await cursor.press('ArrowRight')
    assert.equal(await rate('rxRate').textContent(), '0.0')
    await cursor.press('ArrowRight')
    assert.equal(await status.innerText(), t.processNetworkReset)
    assert.equal(await rate('rxRate').textContent(), '—')
    await capture('reset')
    await page.locator('[data-process-pid="72"]').press('Enter')
    await button('processSampleStart').waitFor()
    await feed([point(20, 6000, 5000, '10101'), point(22, 6100, 5000, '10101')])
    await button('processSampleStart').click()
    await trends.locator('[data-network-status="baseline"]').waitFor()
    assert.equal(await panel.locator('[data-point]').count(), 1)
    assert.equal(await rate('rxRate').textContent(), '—')
    assert.ok((await panel.locator('[data-network-scope]').innerText()).includes('10101'))
    await capture('switch')
    await trends.locator('[data-network-status="ok"]').waitFor()
    await button('processSampleStop').click()
    assert.equal(await rate('rxRate').textContent(), '50.0')
    assert.equal(await rate('txRate').textContent(), '0.0')
    assert.deepEqual((await panel.locator('tbody tr').first().locator('td').allTextContents()).slice(4, 6), ['100', '0'])
    return capture('second')
  }
  await feed([sample(10, 100, 16, 10), sample(12, 350, 64, 130), sample(14, 350, 0, 130)])
  await button('processSampleStart').click()
  if (phase === 'compare') {
    await panel.locator('[data-point="ok"]').nth(1).waitFor({ state: 'attached', timeout: 15000 })
    await button('processSampleStop').click()
    assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
    await values('peak', [125, 64, 60])
    return comparison({ page, profile, capture, restored: false })
  }
  await panel.locator('[data-point="unavailable"]').first().waitFor({ state: 'attached', timeout: 15000 })
  await button('pause').click()
  await panel.locator('[data-point="paused"]').waitFor({ state: 'attached' })
  assert.equal(await panel.getAttribute('data-sampling'), 'paused')
  for (const metric of ['cpu', 'memory', 'fps']) {
    const chart = trends.locator('svg[data-metric="' + metric + '"]')
    assert.ok(await chart.isVisible())
    assert.match(await chart.locator('path').first().getAttribute('d'), /L/)
  }
  assert.ok(await trends.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await values('peak', [125, 64, 60])
  await cursor.press('Home')
  await values('reading', [undefined, 16, undefined])
  await cursor.press('ArrowRight')
  await values('reading', [125, 64, 60])
  await capture('peak')
  await cursor.press('ArrowRight')
  await values('reading', [0, 0, 0])
  await cursor.press('ArrowRight')
  await values('reading', [])
  assert.ok((await trends.innerText()).includes(t.processSampleUnavailable))
  await capture('missing')
  await cursor.press('End')
  await feed([sample(20, 400, 32, 300)])
  await button('resume').click()
  // A pause longer than 5 s makes the new baseline a gap. Neither may
  // bridge the pause when computing CPU or mirror FPS.
  await panel.locator('tbody > tr:first-child:is([data-point="baseline"], [data-point="gap"])').waitFor({ state: 'attached' })
  await button('processSampleStop').click()
  assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
  await values('reading', [undefined, 32, undefined])
  await values('peak', [125, 64, 60])
  await capture('stopped')
  // Same PID and UID, different process start times. Discard the new process's RSS.
  await feed([sample(30, 500, 8, 400), sample(32, 550, 128, 520, '456')])
  await button('processSampleStart').click()
  await panel.locator('[data-point="changed"]').waitFor({ state: 'attached' })
  assert.equal(await panel.getAttribute('data-sampling'), 'stopped')
  assert.equal(await panel.locator('[data-point]').count(), 2)
  await values('peak', [undefined, 8, undefined])
  await values('reading', [])
  await capture('pid-reused')
}

async function runWindow({ language, theme, evidence, profile, scratch, port, report, phase }) {
  const { _electron } = require('playwright-core')
  const { closeOwnedApplication } = await import('./lib/live-probe-lifecycle.mjs')
  const { waitForWindowVisible } = await import('./lib/smoke-window.mjs')
  const env = { ...process.env, OHOS_HDC_SERVER_PORT: String(port), PLUS_TREND_SCENE: phase }
  delete env.ELECTRON_RUN_AS_NODE
  const initialPolls = report.hdcPolls
  const instance = { phase, confirmed: false }
  report.instances.push(instance)
  const app = await _electron.launch(desktopProbeOptions(profile, {
    executablePath: require('electron'), args: [scratch], cwd: root, env, timeout: 20000,
  }))
  const child = app.process()
  instance.childPid = child.pid
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(8000)
    const info = await app.evaluate(({ app }) => ({ profile: app.getPath('userData'), pid: process.pid,
      parent: process.ppid, port: process.env.OHOS_HDC_SERVER_PORT, version: process.versions.electron }))
    assert.equal(await fs.realpath(info.profile), profile)
    assert.equal(info.port, env.OHOS_HDC_SERVER_PORT)
    assert.equal(info.version, pkg.devDependencies.electron)
    instance.pid = info.pid
    assert.ok(child.pid === info.pid || child.pid === info.parent)
    await page.waitForURL(pathToFileURL(path.join(root, 'dist/renderer/index.html')).href)
    await waitForWindowVisible(await app.browserWindow(page))
    await page.locator('html[lang="' + language + '"] [data-workspace][data-theme="' + theme + '"]').waitFor()
    await drive({ app, page, language, evidence, report, phase, profile })
    assert.deepEqual(await page.pageErrors(), [])
    assert.ok(report.hdcPolls > initialPolls)
    assert.equal(report.unexpectedHdcCommands, 0)
  } finally {
    await closeOwnedApplication(app)
    instance.exitCode = child.exitCode
    assert.equal(instance.exitCode, 0)
    if (instance.pid && instance.pid !== child.pid) assert.throws(() => process.kill(instance.pid, 0), { code: 'ESRCH' })
    instance.confirmed = true
  }
}

async function verify(language, theme, evidence, scenario) {
  const scratch = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'plus-trends-'))
  const profile = path.join(scratch, 'profile')
  const report = { language, theme, hdcPolls: 0, unexpectedHdcCommands: 0, steps: [], instances: [], passed: false }
  const hdc = emptyHdc(report)
  try {
    await fs.mkdir(path.join(profile, 'data'), { recursive: true })
    await fs.writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({ language, theme }))
    const { name, productName, version } = pkg
    await fs.writeFile(path.join(scratch, 'package.json'), JSON.stringify({ name, productName, version, main: 'boot.cjs' }))
    await fs.writeFile(path.join(scratch, 'boot.cjs'), 'require(' + JSON.stringify(__filename) + ')')
    hdc.server.listen(0, '127.0.0.1')
    await once(hdc.server, 'listening')
    for (const phase of scenario === 'compare' ? ['compare', 'restore'] : [scenario]) {
      await runWindow({ language, theme, evidence, profile, scratch, port: hdc.server.address().port, report, phase })
    }
  } catch (error) {
    report.error = error.stack
    throw error
  } finally {
    await hdc.close()
    if (scenario !== 'compare') Object.assign(report, report.instances[0])
    report.confirmed = report.instances.length > 0 && report.instances.every(instance => instance.confirmed)
    if (report.confirmed) {
      await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 })
      await assert.rejects(fs.stat(scratch), { code: 'ENOENT' })
      report.cleaned = true
    } else report.retainedScratch = scratch
    report.passed = !report.error && report.cleaned === true
    await fs.writeFile(path.join(evidence, language + '.json'), JSON.stringify(report, null, 2))
  }
  console.log('PASS', language, theme, 'after cleanup')
}

async function main() {
  const flag = process.argv[2]
  const scenario = ['--compare', '--lab', '--network', '--workflow', '--harmony'].includes(flag) ? flag.slice(2) : 'trends'
  assert.equal(process.argv.length, scenario === 'trends' ? 2 : 3, 'Expected no arguments, --compare, --lab, --network, --workflow or --harmony')
  const base = path.join(root, '.device-regression/evidence')
  await fs.mkdir(base, { recursive: true })
  const prefix = scenario === 'harmony' ? 'harmony-trends' : 'android-' + (scenario === 'compare' ? 'comparison' : scenario)
  const evidence = await fs.mkdtemp(path.join(base, prefix + '-'))
  console.log('Evidence:', evidence)
  await verify('en-US', 'light', evidence, scenario)
  await verify('zh-CN', 'dark', evidence, scenario)
}

if (process.versions.electron) boot()
else main().catch(error => { console.error(error); process.exitCode = 1 })
