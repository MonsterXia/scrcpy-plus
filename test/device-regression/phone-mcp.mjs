// SPDX-License-Identifier: MIT
import path from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { PNG } from 'pngjs'
import { check, root } from './config.mjs'
import { until } from './observations.mjs'
import { withCleanup } from './result.mjs'
import { cleanup } from './runner.mjs'

function button(data, label) {
  const matches = data.elements.filter(item => item.label === label && item.role === 'Button')
  check(matches.length === 1, 'Missing or ambiguous SP Check button')
  return matches[0]
}
function field(data) {
  const matches = data.elements.filter(item => item.role === 'EditText')
  check(matches.length === 1, 'Missing or ambiguous SP Check field')
  return matches[0]
}

// Verify the numbered image itself, including the badge pixels at the Tap button.
// No device screenshots, layouts, serials or input text are written to disk.
function verifyScreen(reply, data, phone, taps) {
  check(data.device === phone.device && data.frame?.annotated && data.text?.includes(phone.target.title),
    'Missing numbered SP Check screen')
  const picture = reply.content.find(part => part.type === 'image' && part.mimeType === 'image/png')
  check(picture, 'Missing inline PNG')
  const { width, height, data: rgba } = PNG.sync.read(Buffer.from(picture.data, 'base64'))
  check(width === data.frame.width && height === data.frame.height, 'Image metadata mismatch')
  const target = button(data, 'Tap ' + taps)
  const [x, y] = target.bounds
  check(rgba.readUInt32BE((y * width + x) * 4) === 0x00dfd2ff, 'Missing button outline')
  check(data.elements.every(item => Number.isSafeInteger(item.id) && item.id > 0) &&
    new Set(data.elements.map(item => item.id)).size === data.elements.length, 'Invalid control numbers')
}

export async function checkAndroidUnlocked(phone) {
  const power = await phone.shell('dumpsys power | grep mWakefulness=')
  const policy = await phone.shell('dumpsys window policy')
  check(power.includes('mWakefulness=Awake'), 'Wake the test phone before starting')
  // Some builds leave showingAndNotOccluded=true even when the keyguard
  // delegate has reported showing=false and inputRestricted=false.
  check(/\bshowing=false\b/i.test(policy) && /\binputRestricted=false\b/i.test(policy) &&
    !/(?:mShowingLockscreen|mKeyguardShowing|\bshowing|\binputRestricted)=true\b/i.test(policy),
    'Unlock the test phone before starting')
}

export async function runPhoneMcp({ app, profile, client, devices, step, teardown }) {
  const [phone] = devices
  check(devices.length === 1 && phone.platform === 'android', 'Select one Android test phone')
  const runtime = await app.evaluate(({ app }) => ({
    command: process.execPath, asar: app.isPackaged ? app.getAppPath() : undefined, pid: process.pid,
  }))
  const mcp = new Client({ name: 'sp-check-phone', version: '1' })
  const transport = new StdioClientTransport({
    command: runtime.command,
    args: [path.join(runtime.asar || path.join(root, 'dist'), 'cli', 'mcp.cjs'),
      '--profile', profile, '--mode', 'simple', '--allow', 'view,input', '--platforms', 'android'],
    env: { ELECTRON_RUN_AS_NODE: '1', PATH: '' }, stderr: 'ignore',
  })
  async function call(name, params) {
    const reply = await mcp.callTool({ name, arguments: params })
    const result = reply.structuredContent
    const code = result?.error?.code
    check(result?.ok && !reply.isError, name + ' failed (' + (/^[A-Z_]+$/.test(code) ? code : 'NO_REPLY') + ')')
    return { reply, data: result.data }
  }
  async function screen(name, params, taps) {
    await phone.guard()
    await phone.foreground()
    const { reply, data } = await call(name, { device: phone.device, ...params })
    if (name !== 'phone_observe') check(data.action === 'completed', 'Unconfirmed phone input')
    await phone.foreground()
    verifyScreen(reply, data, phone, taps)
    return data
  }
  await withCleanup(async () => {
    await step('embedded simple MCP and selected device', async () => {
      await mcp.connect(transport)
      const status = await call('phone_list', { statusOnly: true })
      check(status.data.pid === runtime.pid && status.data.ready && status.data.wdaMode === 'external',
        'Wrong simple MCP desktop')
      const { data } = await call('phone_list', {})
      check(data.devices.some(d => d.device === phone.device && d.state === 'ready'), 'Test device not ready')
      await checkAndroidUnlocked(phone)
    })
    await step('SP Check install and foreground', async () => {
      await phone.install(0)
      const ui = await phone.launch()
      check(ui.taps === 0, 'SP Check was not freshly installed')
    })
    let state
    await step('numbered phone_observe', async () => {
      await phone.requireIdle()
      state = await screen('phone_observe', {}, 0)
      check(!field(state).focused, 'SP Check field already focused')
    })
    await step('phone_tap by number and verify exactly one tap', async () => {
      const id = button(state, 'Tap 0').id
      state = await screen('phone_tap', { id }, 1)
      check(!state.elements.some(e => e.id === id) && (await phone.layout()).taps === 1, 'Stale tap result')
    })
    await step('focus SP Check field by number', async () => {
      state = await screen('phone_tap', { id: field(state).id }, 1)
      check(field(state).focused, 'SP Check field not focused')
    })
    await step('phone_type once and verify text via CLI', async () => {
      const text = 'spcheck739'
      state = await screen('phone_type', { text }, 1)
      const ui = await phone.layout()
      check(ui.taps === 1 && field(state).label === text && ui.nodes.some(n => n.text === text),
        'SP Check did not receive exactly the expected text')
    })
  }, () => withCleanup(async () => {
    await teardown('simple MCP disconnect and mirror shutdown', async () => {
      await mcp.close()
      await until(async () => {
        await client.sameInstance()
        const sessions = await client.cli('sessions.list')
        return sessions.every(row => row.deviceKey !== phone.device || row.state === 'stopped')
      }, 'simple MCP mirror shutdown', 30000, 600)
    })
  }, () => cleanup(client, devices, teardown)))
}
