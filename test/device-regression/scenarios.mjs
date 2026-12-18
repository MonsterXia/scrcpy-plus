// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { check } from './config.mjs'
import { checkDom, until, webTargets } from './observations.mjs'
import { VerificationError } from './result.mjs'

export async function framesAndTap(phone, expectedGeneration) {
  const ui = await phone.layout()
  const first = await phone.frame()
  await until(async () => (await phone.frame()).sequence > first.sequence, 'new presented frame')
  const updated = await phone.tap('Tap ' + ui.taps, { expectedGeneration })
  check(updated.taps === ui.taps + 1, 'Tap did not increment exactly once')
}

// The first install writes three independent markers. Observe them after
// upgrade, cache-only cleanup and data cleanup via the app's UI.
export async function storage(phone, step) {
  const test = (name, fn) => step(phone.platform + ' ' + name, fn)
  await test('write markers', async () => {
    check((await phone.layout()).flags === 'F0 C0 P0', 'Unexpected initial data')
    await phone.start()
    check((await phone.tap('Mark')).flags === 'F1 C1 P1', 'Marker write failed')
    await phone.release()
    await phone.appAction('stop')
  })
  await test('upgrade preserves markers', async () => {
    await phone.install(1)
    check((await phone.launch()).flags === 'F1 C1 P1', 'Upgrade lost markers')
  })
  const info = await phone.identity()
  if (phone.platform === 'harmony' || info.supportsCleanCache) {
    await test('clear cache', async () => {
      await phone.appAction('stop')
      await phone.appAction('clear-cache')
      check((await phone.launch()).flags === 'F1 C0 P1', 'Cache cleanup changed the wrong data')
    })
  } else {
    step.skip('android clear cache', 'Device does not support cache-only cleanup')
  }
  await test('clear data', async () => {
    await phone.appAction('stop')
    await phone.appAction('clear-data')
    check((await phone.launch()).flags === 'F0 C0 P0', 'Data cleanup left markers')
  })
}

export async function webviews(phone) {
  const { device, client } = phone
  for (const count of [1, 2, 0]) {
    const ui = await phone.tap('Tabs ' + ((count + 2) % 3))
    check(ui.count('Tabs') === count, 'Wrong fixture tab count')
    await until(async () => {
      await phone.foreground()
      return webTargets(await client.cli('webviews.list', { device }), count)
    }, 'offline WebViews')
    for (const send of [client.cli, client.tool]) {
      await phone.foreground()
      const rows = await send('webviews.list', { device })
      check(webTargets(rows, count), 'Unexpected foreground WebViews')
      for (const row of rows) {
        await phone.foreground()
        const letter = row.title === 'SPWeb-A-726' ? 'A' : 'B'
        checkDom(await send('webviews.dom', { device, targetId: row.id }), letter)
      }
    }
  }
}

export async function rotateIphone(phone) {
  const rotations = new Set()
  for (const control of ['Wide', 'Right']) {
    check(!(await phone.layout()).wide, 'Expected portrait before rotation')
    console.log('Checking rotation', control)
    const wide = await phone.tap(control, { rotation: true })
    const frame = await phone.frame()
    check(wide.wide && frame.width > frame.height && [90, 270].includes(frame.rotation),
      'Expected landscape frame after rotation')
    rotations.add(frame.rotation)
    const tapped = await phone.tap('Tap ' + wide.taps)
    check(tapped.taps === wide.taps + 1, 'Landscape tap missed')
    let scrolls = tapped.count('Scroll')
    for (const gesture of ['swipe', 'scroll']) {
      const { frameId, width, height, rotation } = await phone.frame()
      check(rotation === frame.rotation, 'Rotation changed during gesture')
      const y = Math.round(height * 0.71)
      const motion = gesture === 'swipe'
        ? { toX: Math.round(width * 0.34), toY: y, durationMs: 160 } : { dx: 0.46, dy: 0 }
      const ui = await phone.input(gesture, {
        frame: frameId, x: Math.round(width * 0.115), y, ...motion,
      })
      check(ui.count('Scroll') === ++scrolls && ui.label(/^Trace RIGHT$/),
        'Landscape gesture did not move right')
    }
    const tall = await phone.tap('Tall', { rotation: true })
    check(!tall.wide && (await phone.frame()).rotation === 0, 'Portrait recovery failed')
  }
  check(rotations.size === 2, 'Both landscape directions must be covered')
}

function checkField(ui, expected) {
  const label = ui.label(/^Focus ON /)
  check(label, 'Fixture text field is not focused')
  const counts = [expected.length, expected.split('\n').length - 1, expected.split('\t').length - 1]
  const digest = createHash('sha256').update(expected).digest('base64')
  check(label === 'Focus ON ' + counts.join(' ') + ' ' + digest, 'Text field content mismatch')
}

export async function keyboard(phone) {
  console.log('Focusing fixture text field')
  let expected = 'SP'
  checkField(await phone.tap('Type', { waitForPrompt: true }), expected)
  for (const [channel, value] of [
    ['cli', 'SP 中文-726!'], ['cli', 'backspace'], ['mcp', 'Test726'], ['mcp', 'backspace'],
    ['cli', 'enter'], ['cli', 'tab'],
  ]) {
    const key = ['enter', 'tab', 'backspace'].includes(value)
    console.log('Checking', channel, key ? value : 'text')
    const args = key ? { key: value } : { text: value }
    const ui = await phone.input(key ? 'key' : 'text', args, { channel: channel === 'mcp' ? 'tool' : 'cli' })
    if (value === 'backspace') expected = expected.slice(0, -1)
    else expected += value === 'enter' ? '\n' : value === 'tab' ? '\t' : value
    checkField(ui, expected)
  }
}

// Only retry read failures expected during USB mode selection. A changed PID,
// partial document, unknown outcome or failed identity check must still abort.
function transientReplugRead(error) {
  return error instanceof VerificationError && (
    /^(apps\.top|layout\.dump) failed \((UNAVAILABLE|TIMEOUT|NOT_FOUND)\)$/.test(error.message) ||
    ['Wrong foreground fixture or missing dimensions', 'Missing Tap counter',
      'Timed out waiting for the original fixture in foreground'].includes(error.message))
}

async function waitForHarmony(phone, readSessions, { now = () => performance.now(), wait = delay }) {
  const deadline = now() + 120000
  let absent = 0, stable, lastFailure
  for (; now() < deadline; await wait(650)) {
    const { devices, errors } = await phone.client.cli('devices.list')
    check(!errors.some(e => e.platform === 'harmony'), 'Cannot prove Harmony disconnection')
    const matches = devices.filter(d => d.key === phone.device)
    check(matches.length <= 1 && matches.every(d => d.platform === phone.platform), 'Ambiguous Harmony device')
    const [target] = matches
    const sessions = await readSessions()
    const old = sessions.find(s => s.sessionId === phone.lease.sessionId && s.deviceKey === phone.device)
    if (absent < 2) absent = target ? 0 : absent + 1
    if (absent < 2 || target?.state !== 'ready' || old?.state !== 'stopped') {
      stable = undefined
      continue
    }

    // Picking a USB mode can re-enumerate the same key between two samples.
    const generation = target.connectionGeneration
    check(Number.isSafeInteger(generation), 'Missing Harmony connection generation')
    if (stable?.generation !== generation) {
      stable = { generation, since: now(), samples: 0, visible: 0 }
    }
    if (++stable.samples < 4 || now() - stable.since < 5000) continue
    try {
      // apps.top can still name SP Check while the USB picker covers it.
      await phone.layout()
    } catch (error) {
      if (!transientReplugRead(error)) throw error
      if (!lastFailure) console.log('Waiting for stable HDC and the original SP Check page.')
      lastFailure = error
      stable = undefined
      continue
    }
    if (++stable.visible === 2 && now() < deadline) return generation
  }
  const detail = lastFailure ? ' (' + lastFailure.message + ')' : ''
  check(false, 'Timed out waiting for HDC disconnect, stable reconnect and old mirror shutdown' + detail)
}

export async function replugHarmony(devices, desktop, clock = {}) {
  const phone = devices.find(d => d.platform === 'harmony')
  const { cli, sameInstance } = phone.client
  const peers = devices.filter(d => d !== phone)
  const revisions = new Map()
  const readSessions = async () => {
    const sessions = await cli('sessions.list')
    for (const peer of peers) {
      const current = sessions.find(s => s.sessionId === peer.lease.sessionId && s.deviceKey === peer.device)
      check(current?.state === 'running' && Number.isSafeInteger(current.revision) &&
        (!revisions.has(peer) || revisions.get(peer) === current.revision), 'Other mirror interrupted')
      revisions.set(peer, current.revision)
    }
    return sessions
  }
  await desktop.checkJpeg()
  await readSessions()
  const previous = phone.lease.sessionId
  console.log('Unplug only the Harmony test device for 8 seconds, reconnect, unlock and return to SP Check.')
  const generation = await waitForHarmony(phone, readSessions, clock)
  await sameInstance()
  await phone.requireIdle(previous)
  await phone.identity()
  await phone.release()
  await phone.layout()
  await readSessions()
  await phone.start(generation)
  check(phone.lease.sessionId !== previous, 'Expected a new mirror')
  await phone.guard(generation)
  await desktop.checkJpeg()
  await readSessions()
  await framesAndTap(phone, generation)
  await sameInstance()
  await readSessions()
}
