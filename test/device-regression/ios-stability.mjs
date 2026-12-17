// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { check } from './config.mjs'
import { withCleanup } from './result.mjs'
import { framesAndTap, keyboard, rotateIphone } from './scenarios.mjs'

// Runs inside the native mirror renderer. A later successful frame cannot
// prove the window never showed a disconnection during the previous action.
export async function observeMirror(view, main) {
  if (view.iosStability) throw Error('Observer already attached')
  const receive = state => {
    if (state.state !== 'running') monitor.interruptions++
  }
  const monitor = view.iosStability = {
    interruptions: 0,
    stop() { off(); delete view.iosStability },
  }
  const off = main.on('nativeMirrorState', receive)
  const info = await main.nativeMirrorInfo()
  receive(info)
  return info.target.key
}

// Keep the last observation across report checkpoints within the same phase.
export function createSoak(phone, verify, { now = Date.now, wait = delay } = {}) {
  let previous, last
  return async duration => {
    const start = now()
    previous ??= start
    let first, samples = 0, maxGapMs = 0
    for (;;) {
      if (last !== undefined) await wait(5000)
      const frame = await phone.frame()
      const current = now()
      check(frame.rotation === 0 && frame.width < frame.height, 'Expected a portrait frame')
      check(last === undefined || frame.sequence > last, 'Presented frames stopped advancing')
      check(current >= previous && current - previous <= 15000, 'Unexpected gap in frame observations')
      maxGapMs = Math.max(maxGapMs, current - previous)
      previous = current
      first ??= frame.sequence
      last = frame.sequence
      samples++
      await verify()
      const verified = now()
      check(verified >= current && verified - current <= 15000, 'Unexpected delay checking the mirror observer')
      if (current - start >= duration) return { samples, first, last, maxGapMs }
    }
  }
}

export async function runIosStability({ app, step }, phone) {
  const read = script => app.evaluate(({ BrowserWindow }, source) => {
    const views = BrowserWindow.getAllWindows().filter(w => w.mirrorView)
    if (views.length !== 1) return
    const view = views[0].mirrorView.webContents
    if (new URL(view.getURL()).searchParams.get('page') !== 'native-mirror') return
    return view.executeJavaScript(source)
  }, script)
  const verify = async () => {
    const count = await read('window.iosStability?.interruptions')
    check(count === 0, count == null ? 'Lost iPhone mirror observer' : 'iPhone mirror interrupted')
  }
  const minutes = async (name, count) => {
    const sample = createSoak(phone, verify)
    for (let i = 1; i <= count; i++) {
      const stats = await step(name + ' minute ' + i + '/' + count, () => sample(60000))
      console.log('Presented frames', JSON.stringify(stats))
    }
  }
  await withCleanup(async () => {
    await step('ios observe mirror continuity', async () => {
      const key = await read('(' + observeMirror.toString() + ')(window, window.main)')
      check(key === phone.device, 'Missing or unexpected iPhone mirror')
      await verify()
    })
    await minutes('ios portrait', 2)
    for (let i = 1; i <= 6; i++) {
      await step('ios both landscape directions ' + i + '/6', async () => {
        await rotateIphone(phone)
        await verify()
      })
    }
    await step('ios CLI and MCP text and keys', () => keyboard(phone))
    await minutes('ios post-rotation', 30)
    await step('ios control after sustained mirroring', async () => {
      await framesAndTap(phone)
      await verify()
    })
  }, () => read('window.iosStability?.stop()'))
}
