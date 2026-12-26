// SPDX-License-Identifier: MIT
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { PNG } from 'pngjs'
import { check, root } from './config.mjs'
import { pointFor, until } from './observations.mjs'
import { checkAndroidUnlocked } from './phone-mcp.mjs'
import { withCleanup } from './result.mjs'
import { cleanup } from './runner.mjs'
import { desktopWorkflows } from './workflow-desktop.mjs'

// Never start cleanup while another phone is still handling a request.
export async function together(phones, operation) {
  const settled = await Promise.allSettled(phones.map(async (phone, index) => operation(phone, index)))
  const errors = settled.filter(row => row.status === 'rejected').map(row => row.reason)
  if (errors.length) throw new AggregateError(errors, 'Phone checks failed')
  return settled.map(row => row.value)
}

async function confirm(phone, taps) {
  await phone.guard()
  const ui = await phone.layout()
  check(ui.taps === taps && !ui.wide, phone.platform + ' unexpected Tap counter or orientation')
  pointFor(ui, ui, 'Tap ' + taps)
  return ui
}

// The original per-device recording is replayed unmodified. Only allow a
// tap in the central half of the current SP Check counter, never another row.
export function checkRecordedTap(ui, recording) {
  const step = recording?.steps?.[0]
  check(recording?.version === 1 && recording.steps.length === 1 && step?.action === 'tap' &&
    Object.keys(step).every(k => ['action', 'x', 'y', 'orientation'].includes(k)) &&
    step.orientation === 'portrait' && !ui.wide &&
    [step.x, step.y].every(n => Number.isFinite(n) && n >= 0 && n < 1), 'Unexpected recording')
  const name = 'Tap ' + ui.taps
  pointFor(ui, ui, name)
  const [x, y, right, bottom] = ui.nodes.find(n => n.text === name && n.button !== false).bounds
  check(Math.abs(step.x * ui.width - (x + right) / 2) < (right - x) / 4 &&
    Math.abs(step.y * ui.height - (y + bottom) / 2) < (bottom - y) / 4,
    'Recorded point no longer inside the SP Check Tap button')
}

function numbered(phone, state, taps, image) {
  const title = phone.target.title
  check(state?.device === phone.device && Array.isArray(state.elements), phone.platform + ' wrong screen')
  check(!state.truncated, phone.platform + ' truncated SP Check controls')
  check(state.elements.length > 0, phone.platform + ' no numbered controls returned')
  check(state.text?.includes(title) || state.elements.some(e => e.label === title),
    phone.platform + ' missing SP Check title')
  const buttons = state.elements.filter(e => e.label === 'Tap ' + taps)
  check(buttons.length === 1 && Number.isSafeInteger(buttons[0].id) && buttons[0].id > 0,
    phone.platform + ' missing or ambiguous numbered Tap button')
  if (image) {
    check(state.frame?.annotated && image.type === 'image' && image.mimeType === 'image/png', 'Missing numbered PNG')
    const decoded = PNG.sync.read(Buffer.from(image.data, 'base64'), { checkCRC: true })
    check(decoded.width === state.frame.width && decoded.height === state.frame.height, 'PNG dimensions changed')
    const [x, y] = buttons[0].bounds
    check(decoded.data.readUInt32BE((y * decoded.width + x) * 4) === 0x00dfd2ff, 'Missing Tap outline')
  }
  return buttons[0].id
}

export function checkBatch(data, phones, actions, isolated = false) {
  const successes = isolated ? 1 : phones.length
  check(data?.total === phones.length && data.results?.length === phones.length, 'Incomplete batch report')
  for (const [i, phone] of phones.entries()) {
    const row = data.results[i]
    const pass = !isolated || i === 0
    check(row.device === phone.device && !row.cleanupFailed, phone.platform + ' wrong result or unreleased lease')
    const failure = row.steps.find(s => !s.ok)
    const code = /^[A-Z_]{1,30}$/.test(failure?.code) ? failure.code : 'NO_CODE'
    check(row.passed === pass && row.steps.length === (pass ? actions.length : 1) &&
      row.steps.every((s, j) => s.action === actions[j] && s.index === j + 1 && s.ok === pass) &&
      row.skipped === actions.length - row.steps.length && (pass || code === 'ASSERTION_FAILED'),
      phone.platform + ' unexpected step ' + (failure ? row.steps.indexOf(failure) + 1 : 'count') + ' (' + code + ')')
  }
  check(data.succeeded === successes && data.passed === !isolated, 'Incorrect batch verdict')
}

export async function runWorkflows(context) {
  const { app, profile, client, devices, step, teardown, metrics } = context
  const keys = devices.map(d => d.device)
  check(keys.length >= 2 && new Set(keys).size === keys.length, 'Require distinct phones')
  const runtime = await app.evaluate(({ app }) => ({
    command: process.execPath, asar: app.isPackaged ? app.getAppPath() : undefined, pid: process.pid,
  }))
  const mcp = new Client({ name: 'sp-check-workflows', version: '1' })
  const transport = new StdioClientTransport({
    command: runtime.command,
    args: [path.join(runtime.asar || path.join(root, 'dist'), 'cli', 'mcp.cjs'),
      '--profile', profile, '--mode', 'automation', '--allow', 'view,input',
      '--platforms', devices.map(d => d.platform).join(',')],
    env: { ELECTRON_RUN_AS_NODE: '1', PATH: '' }, stderr: 'ignore',
  })
  async function call(name, params) {
    const reply = await mcp.callTool({ name, arguments: { ...params, timeoutMs: 90000 } },
      undefined, { timeout: 112000 })
    const result = reply.structuredContent
    const code = result?.error?.code
    check(result?.ok && !reply.isError, name + ' failed (' + (/^[A-Z_]+$/.test(code) ? code : 'NO_REPLY') + ')')
    return { data: result.data, content: reply.content }
  }
  async function batch(name, phones, params, isolated = false) {
    const steps = params.steps || params.recording?.steps || [params.step]
    const result = await call(name, { devices: phones.map(d => d.device), parallelism: phones.length, ...params })
    const { data } = result
    checkBatch(data, phones, steps.map(s => s.action), isolated)
    metrics.push({
      tool: name, ms: data.elapsedMs, expectedFailure: isolated,
      results: data.results.map((r, i) => ({ platform: phones[i].platform, passed: r.passed,
        ms: r.elapsedMs, completed: r.steps.filter(s => s.ok).length, skipped: r.skipped })),
    })
    return result
  }
  const verify = taps => together(devices, phone => confirm(phone, taps))
  const parallel = async (action, taps) => {
    const { data, content } = await batch('phone_parallel', devices, { step: action, image: true })
    const ids = data.results.map(({ screen }, i) => {
      check(screen?.imageIndex === i + 1 && content[i + 1], 'Missing indexed image')
      return numbered(devices[i], screen, taps, content[i + 1])
    })
    check(new Set(ids).size === ids.length, 'Control IDs overlap across phones')
    const total = data.results.reduce((ms, row) => ms + row.elapsedMs, 0)
    check(data.elapsedMs < total, 'Device execution did not overlap')
    await verify(taps)
  }

  let closing
  const disconnect = () => closing ??= teardown('automation MCP disconnect and mirror shutdown', async () => {
    await mcp.close()
    await until(async () => {
      await client.sameInstance()
      const sessions = await client.cli('sessions.list')
      return sessions.every(row => !keys.includes(row.deviceKey) || row.state === 'stopped')
    }, 'workflow mirror shutdown', 35000, 500)
  })
  await withCleanup(async () => {
    await step('embedded automation MCP and selected phones', async () => {
      await mcp.connect(transport)
      const { data: status } = await call('phone_list', { statusOnly: true })
      check(status.pid === runtime.pid && status.ready && status.wdaMode === 'external', 'Wrong MCP desktop')
      const { data } = await call('phone_list', {})
      for (const phone of devices) {
        check(data.devices.some(d => d.device === phone.device && d.state === 'ready'), 'Phone not ready')
        if (phone.platform === 'android') await checkAndroidUnlocked(phone)
        await phone.requireIdle()
      }
    })
    // Each platform can show a short-lived installation prompt. Start them
    // together so a device doesn't auto-lock while another is being set up.
    await together(devices, phone =>
      step(phone.platform + ' install and launch SP Check at Tap 0', async () => {
        await phone.install(0)
        const ui = await phone.launch({ waitForPrompt: true })
        check(!ui.wide && ui.taps === 0, 'Expected fresh portrait SP Check')
      }))
    await step('phone_parallel numbered screens at Tap 0', async () => {
      await verify(0)
      await parallel({ action: 'observe' }, 0)
    })
    await step('phone_parallel unique label Tap 0 to Tap 1', async () => {
      await verify(0)
      await parallel({ action: 'tap', label: 'Tap 0' }, 1)
    })
    await step('phone_test wait, positive and negative assertions', async () => {
      await batch('phone_test', devices, { steps: [
        { action: 'wait', text: 'SPProof', timeoutMs: 20000 },
        { action: 'assert_text', text: 'Tap 1' },
        { action: 'assert_not_text', text: 'WRITE ERROR' },
      ] })
    })
    await step('phone_test intentional mismatch stops only unmatched devices', async () => {
      await batch('phone_test', devices, { steps: [
        { action: 'assert_text', text: devices[0].target.title },
        { action: 'assert_text', text: 'Tap 1' },
      ] }, true)
      await verify(1)
    })
    const recordings = []
    for (const phone of devices) {
      await step(phone.platform + ' phone_record one numbered click Tap 1 to Tap 2', async () => {
        const device = phone.device
        await confirm(phone, 1)
        const view = await call('phone_observe', { device, image: false })
        const id = numbered(phone, view.data, 1)
        const start = await call('phone_record', { command: 'start', device })
        check(start.data.active && start.data.device === device && start.data.count === 0, 'Recorder not empty')
        await phone.foreground()
        const tap = await call('phone_tap', { device, id, image: false })
        check(tap.data.action === 'completed' && tap.data.observed !== false, 'Unconfirmed recorded tap')
        numbered(phone, tap.data, 2)
        const { data } = await call('phone_record', { command: 'stop' })
        check(!data.active && !data.full && data.count === 1, 'Incomplete recording')
        checkRecordedTap(await confirm(phone, 2), data.recording)
        recordings.push(data.recording)
      })
    }
    await step('concurrent phone_replay original recordings Tap 2 to Tap 3', async () => {
      const screens = await verify(2)
      screens.forEach((ui, i) => checkRecordedTap(ui, recordings[i]))
      await together(devices, async (phone, i) => {
        const { data } = await batch('phone_replay', [phone], { recording: recordings[i], image: true })
        numbered(phone, data.results[0].screen, 3)
      })
      await verify(3)
    })
    await step('one shared phone_replay by current control label Tap 3 to Tap 4', async () => {
      // Different layouts need a semantic locator. Do not send raw coordinates
      // recorded on one phone to another model.
      await verify(3)
      const recording = { version: 1, steps: [{ action: 'tap', label: 'Tap 3' }] }
      const { data } = await batch('phone_replay', devices, { recording, image: true })
      devices.forEach((phone, i) => numbered(phone, data.results[i].screen, 4))
      await verify(4)
    })
    await disconnect()
    await step('bundled CLI run parallel SP Check sample', async () => {
      await verify(4)
      const args = [path.join(runtime.asar || path.join(root, 'dist'), 'cli', 'index.cjs'),
        'workflow', 'run', '--file', path.join(root, 'docs/scrcpy-plus/automation/sp-check.json'), '--profile', profile,
        '--json', '--timeout-ms', '90000', ...keys.map(key => '--device=' + key)]
      const reply = await promisify(execFile)(runtime.command, args,
        { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PATH: '' }, timeout: 115000, windowsHide: true })
        .catch(error => ({ stdout: error.stdout, code: error.code }))
      // The CLI also returns a structured per-device report on exit code 1.
      // Keep the step and error code, never stdout, stderr or launch arguments.
      let result
      try { result = JSON.parse(reply.stdout) } catch { /* No complete report. */ }
      const code = result?.error?.code
      check(result?.ok, 'Embedded CLI failed (' + (/^[A-Z_]+$/.test(code) ? code : 'NO_REPLY') + ')')
      checkBatch(result.data, devices, ['wait', 'assert_text', 'assert_not_text'])
      check(!('code' in reply), 'Unexpected workflow exit code')
      await verify(4)
      for (const d of devices) await d.requireIdle()
    })
    await desktopWorkflows(context, confirm, checkRecordedTap)
  }, () => withCleanup(() => closing ? Promise.resolve() : disconnect(), () => cleanup(client, devices, teardown)))
}
