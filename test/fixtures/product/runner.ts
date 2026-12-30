// SPDX-License-Identifier: MIT
// Bundled only into the short-lived desktop verification package. Keep the
// workflow engine, issue preview, JSON validation and file writer intact.
import { dialog, type IpcMainInvokeEvent } from 'electron'
import path from 'node:path'
import { deviceCapabilities } from '../../../src/common/automation/capabilities'
import type { ITarget } from '../../../src/common/types'
import { DesktopWorkflow } from '../../../src/main/automation/desktopWorkflow'
import { mirrorRecording } from '../../../src/main/automation/mirrorRecording'
import { workflowFiles } from '../../../src/main/automation/workflowFiles'
import JsonFileStore from '../../../src/main/lib/JsonFileStore'
import { i18n } from '../../../src/share/common/i18n'

type Sample = { name: string; state: string; png: Buffer }
const size = { width: 1080, height: 2400 }
const enabled = new Set(['sessions.start', 'layout.dump', 'screen.capture'])

function layout(ios: boolean, { name, state }: Sample) {
  const labels = [name, state]
  if (labels.some(label => /[<>&"]/.test(label))) throw Error('Invalid sample text')
  const nodes = labels.map((label, index) => ({
    type: 'StaticText', label, visible: true, enabled: true,
    rect: { x: 66, y: index ? 2106 : 996, width: 948, height: index ? 171 : 114 },
  }))
  return {
    artifact: { ...size, mimeType: ios ? 'application/json' : 'application/xml' },
    bytes: Buffer.from(ios
      ? JSON.stringify({ screenWidth: size.width, screenHeight: size.height, elements: nodes })
      : '<hierarchy rotation="0">' + nodes.map(({ label, rect: { x, y, width, height } }) =>
        `<node class="TextView" text="${label}" bounds="[${x},${y}][${x + width},${y + height}]"/>`).join('') + '</hierarchy>'),
  }
}

export function simulate(devices: ITarget[], samples: Map<string, Sample>, audit: { commands: string[][] },
  scratch: string, language: 'zh-CN' | 'en-US') {
  let sequence = 0
  const runner = new DesktopWorkflow({
    store: new JsonFileStore(path.join(scratch, 'profile', 'data', 'phone-workflows.json')),
    ready: async () => true,
    orientation: () => 'portrait',
    canRecord: () => false,
    recorder: mirrorRecording,
    async readCheckpoint(id, context) {
      context.signal.throwIfAborted()
      audit.commands.push(['checkpoint', id])
      return {
        metadata: { ...size, generation: 1, rotation: 0, capturedAt: Date.now(), sequence: ++sequence },
        png: samples.get(id)!.png,
      }
    },
    async call(op, params, context) {
      context.signal.throwIfAborted()
      if (op === 'devices.list')
        return { devices: devices.map(device => ({ ...device, capabilities: deviceCapabilities(device, enabled) })), errors: [] }
      const device = devices.find(d => d.key === (params.device ?? params.session ?? params.lease))
      if (!device) throw Error('Unknown sample device')
      const { key, platform } = device
      audit.commands.push([op, key])
      switch (op) {
        case 'sessions.start': return { deviceKey: key, platform, sessionId: key, leaseId: key }
        case 'sessions.get':
        case 'sessions.wait': return { state: 'running' }
        case 'sessions.release': return {}
        case 'screen.capture':
          return { frame: { ...size, frameId: 'f' + ++sequence, sessionId: key, stale: false }, bytes: samples.get(key)!.png }
        case 'layout.dump': return layout(platform === 'ios', samples.get(key)!)
        default: throw Error('Unexpected sample operation ' + op)
      }
    },
  })
  return async (original: (event: IpcMainInvokeEvent, input: { command: string }) => Promise<unknown>, event: IpcMainInvokeEvent, value: { command: string }) => {
    await original(event, { command: 'status' })
    i18n.locale(language)
    if (value.command !== 'export-file') return runner.handle(value)
    const choose = dialog.showSaveDialog
    dialog.showSaveDialog = async (_owner, options) => {
      if (options.defaultPath !== 'scrcpy-plus-workflow.json') throw Error('Unexpected file')
      return { canceled: false, filePath: path.join(scratch, 'sample.json') }
    }
    try {
      return await runner.handle(value, undefined, workflowFiles(event.sender, () => {
        if (event.senderFrame !== event.sender.mainFrame) throw Error('Not the main document')
      }))
    } finally { dialog.showSaveDialog = choose }
  }
}
