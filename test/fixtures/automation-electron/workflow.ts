// SPDX-License-Identifier: MIT
// Temporary desktop verification package only. Use the production workflow
// engine with synthetic device I/O, never the host's USB or HDC devices.
import { app, BrowserWindow, ipcMain } from 'electron'
import { readFile } from 'node:fs/promises'
import * as path from 'node:path'
import { PNG } from 'pngjs'
import { i18n, resolveLocale } from '../../../src/share/common/i18n'
import { DesktopWorkflow } from '../../../src/main/automation/desktopWorkflow'
import { saveWorkflowReport } from '../../../src/main/automation/saveWorkflowReport'
import { mirrorRecording } from '../../../src/main/automation/mirrorRecording'
import type { ITarget, NativeMirrorInput } from '../../../src/common/types'

export function simulate(inventory: ITarget[], audit: { commands: string[][] }, scratch: string) {
  const devices = inventory.filter((d) => d.state === 'ready')
  for (const device of devices) device.connectionId = device.key.slice(device.key.indexOf(':') + 1)
  const session = new Map<string, BrowserWindow>()
  const owner = new Map<number, string>()
  let frame = 0
  const size = { width: 1080, height: 2400 }
  const frameImage = new PNG({ ...size })
  frameImage.data.fill(255)
  for (const top of [1550, 1750]) {
    for (let y = top; y < top + 100; ++y) {
      for (let x = 140; x < 940; ++x)
        frameImage.data.writeUInt32BE(top === 1550 ? 0x245acaff : 0xdde5efff, (y * size.width + x) * 4)
    }
  }
  const screenshot = PNG.sync.write(frameImage)
  ipcMain.handle('simulated-mirror', async (e, input: NativeMirrorInput) => {
    const device = owner.get(e.sender.id)
    if (!device) throw Error('Invalid simulated sender')
    await mirrorRecording.observe(
      device,
      async () => {},
      (capture, time, layout) => capture.native(input, time, layout),
    )
  })
  const runner = new DesktopWorkflow({
    recorder: mirrorRecording,
    readCheckpoint: async (id, c) => {
      c.signal.throwIfAborted()
      audit.commands.push(['checkpoint', id])
      return { metadata: { ...size, generation: 1, rotation: 0, capturedAt: Date.now(), sequence: ++frame },
        png: screenshot }
    },
    ready: async () => true,
    canRecord: (key) => session.has(key),
    recordingSource: (key) => {
      const win = session.get(key)
      if (!win || devices.find((device) => device.key === key)?.platform !== 'android') return
      return {
        platform: 'android',
        width: 1080,
        height: 2400,
        rotation: 0,
        current: () => win === session.get(key),
        read: async () => ({
          artifact: { mimeType: 'application/xml', width: 1080, height: 2400 },
          bytes: Buffer.from(`<hierarchy rotation="0">
            <node class="Button" text="Continue" bounds="[140,1750][940,1850]"/>
            <node class="Button" text="Cancel" bounds="[140,1950][940,2050]"/>
          </hierarchy>`),
        }),
      }
    },
    store: {
      get() {
        throw Error('Use the real library')
      },
      set() {
        throw Error('Use the real library')
      },
    },
    call: async (op, params, c) => {
      c.signal.throwIfAborted()
      if (op === 'devices.list') return { devices, errors: [] }
      const device = devices.find((d) => d.key === (params.device ?? params.session ?? params.lease))
      if (!device) throw Error('Unexpected device')
      const { key, platform } = device
      audit.commands.push([op, key])
      switch (op) {
        case 'sessions.start':
          return { deviceKey: key, platform, sessionId: key, leaseId: key }
        case 'sessions.wait':
        case 'sessions.get':
          return { state: 'running' }
        case 'sessions.release':
          return {}
        case 'screen.capture':
          return {
            frame: { frameId: 'f' + ++frame, sessionId: key, ...size, stale: false },
            bytes: screenshot,
          }
        case 'layout.dump': {
          const ios = platform === 'ios'
          // Both buttons moved up by 200 px. The recorded point now hits Cancel.
          const source = ios
            ? JSON.stringify({
                screenWidth: 1080,
                screenHeight: 2400,
                elements: [
                  { type: 'StaticText', label: 'Ready iOS', rect: { x: 10, y: 20, width: 200, height: 50 } },
                  { type: 'Button', label: 'Continue', rect: { x: 140, y: 1550, width: 800, height: 100 } },
                  { type: 'Button', label: 'Cancel', rect: { x: 140, y: 1750, width: 800, height: 100 } },
                ],
              })
            : `<hierarchy>
                <node class="TextView" text="Ready Android" bounds="[10,20][210,70]"/>
                <node class="Button" text="Continue" bounds="[140,1550][940,1650]"/>
                <node class="Button" text="Cancel" bounds="[140,1750][940,1850]"/>
                <node class="Link" text="Continue" bounds="[140,1950][940,2050]"/>
              </hierarchy>`
          return {
            artifact: { mimeType: ios ? 'application/json' : 'application/xml', width: 1080, height: 2400 },
            bytes: Buffer.from(source),
          }
        }
        case 'input.text':
          if (params.text !== 'demo-binding') throw Error('Wrong variable')
          return { observationToken: 'text' }
        case 'input.tap':
          if (params.x !== 540 || params.y !== 1600) throw Error('Wrong coordinates')
          return { observationToken: 'tap' }
        default:
          throw Error('Unexpected device operation')
      }
    },
  })
  return {
    getMirrorSessions: () =>
      devices
        .filter((d) => session.has(d.key))
        .map((d) => ({ ...d, deviceKey: d.key, id: d.key, state: 'running' })),
    focusMirror: (_, key: string) => session.get(key)?.focus(),
    async showScreencast(_, key: string) {
      if (!devices.some((d) => d.key === key) || session.has(key)) throw Error('Unexpected mirror')
      const win = new BrowserWindow({
        width: 300,
        height: 465,
        webPreferences: {
          preload: path.join(scratch, 'mirror.cjs'),
          contextIsolation: true,
          sandbox: true,
        },
      })
      const id = win.webContents.id
      session.set(key, win)
      owner.set(id, key)
      win.on('closed', () => {
        owner.delete(id)
        session.delete(key)
        mirrorRecording.interrupt(key)
      })
      await win.loadFile(path.join(scratch, 'mirror.html'))
    },
    async deviceRequest(original, event, value) {
      if (['save', 'list', 'delete'].includes(value.command)) return original(event, value)
      // Keep the real main-document owner check for every simulated request.
      await original(event, { command: 'status' })
      if (value.command === 'preview-report') {
        // The simulated runner is bundled separately from the main process
        // and has its own locale. Read the same temporary profile preference.
        const file = path.join(scratch, 'profile', 'data', 'settings.json')
        const settings = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'))
        i18n.locale(resolveLocale(settings.language) ?? resolveLocale(app.getLocale()) ?? 'en-US')
      }
      return runner.handle(value, (html) => saveWorkflowReport(event.sender, html, () => {
        if (event.senderFrame !== event.sender.mainFrame) throw Error('Not the main document')
      }))
    },
  }
}
