// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { ReportLogReply, ReportLogs } from 'common/problemReport'
import { getWin } from 'share/main/lib/window'
import { matchesLogcat, matchesWorkflowLogcat } from '../lib/devices/androidStreams'
import { matchesHilog } from '../lib/hdc/hilog'
import { AndroidMirror } from '../lib/devices/android'
import type { ReportSource } from './problemReport'

type Reply = ReportLogReply | 'unavailable' | 'tooLarge'
type Snapshot = ReportLogs | 'unavailable' | 'tooLarge'
const pending = new Map<string, (event: IpcMainInvokeEvent, reply: Reply) => void>()
const latest = new WeakMap<WebContents, string>()
const owners = new WeakMap<WebContents, { token: string; valid: () => boolean }>()

function matches(origin: ReportSource, stream: string) {
  if (!origin.connected()) return false
  if (origin.backend instanceof AndroidMirror) {
    return matchesLogcat(stream, origin.target.key, origin.backend)
  }
  const generation = origin.target.connectionGeneration
  return !origin.backend && generation !== undefined && matchesHilog(stream, origin.target.key, generation)
}

export function logsCurrent(sender: WebContents, token?: string) {
  if (token === undefined) return true
  const owner = owners.get(sender)
  return !!owner && owner.token === token && owner.valid()
}

async function requestReportLogs(
  sender: WebContents, frame: IpcMainInvokeEvent['senderFrame'], key: string,
  source: ReportLogs['source'], matchesStream: (id: string) => boolean,
  includeTraces = false,
): Promise<Snapshot> {
  const workspace = getWin('main')?.webContents
  if (!workspace || workspace.isDestroyed() || !frame) return 'unavailable'
  const workspaceFrame = workspace.mainFrame
  const request = randomUUID()
  latest.set(sender, request)
  const response = Promise.withResolvers<Reply>()
  const timer = setTimeout(() => response.resolve('unavailable'), 2000)
  pending.set(request, (event, reply) => {
    if (event.sender === workspace && event.senderFrame === workspaceFrame) response.resolve(reply)
  })
  try {
    workspaceFrame.send('requestReportLogs', request, key, includeTraces)
    const reply = await response.promise
    if (typeof reply === 'string') return reply
    const { stream, conditions, rows } = reply
    const valid = () => !sender.isDestroyed() && sender.mainFrame === frame &&
      !workspace.isDestroyed() && workspace.mainFrame === workspaceFrame &&
      getWin('main')?.webContents === workspace && matchesStream(stream)
    if (latest.get(sender) !== request || !valid()) return 'unavailable'
    const token = randomUUID()
    owners.set(sender, { token, valid })
    return { token, source, conditions, rows, ...(includeTraces && reply.traces && { traces: reply.traces }) }
  } finally {
    clearTimeout(timer)
    pending.delete(request)
  }
}

export function workflowLogSource(sender: WebContents) {
  return {
    async read({ device, platform, generation }: {
      device: string; platform: 'android' | 'harmony'; generation: number
    }): Promise<Snapshot> {
      if (sender.isDestroyed() || getWin('main')?.webContents !== sender) return 'unavailable'
      // Invalidate the previous draft even if a second read fails or times out.
      owners.delete(sender)
      latest.delete(sender)
      if (!Number.isSafeInteger(generation) || (platform !== 'android' && platform !== 'harmony')) return 'unavailable'
      return platform === 'android'
        ? requestReportLogs(sender, sender.mainFrame, device, 'Logcat',
          id => matchesWorkflowLogcat(id, device, generation), true)
        : requestReportLogs(sender, sender.mainFrame, device, 'HiLog',
          id => matchesHilog(id, device, generation), true)
    },
    current: (token: string) => typeof token === 'string' &&
      getWin('main')?.webContents === sender && logsCurrent(sender, token),
  }
}

export function registerReportLogs(source: (event: IpcMainInvokeEvent) => ReportSource) {
  ipcMain.handle('replyReportLogs', (event, request: string, reply: Reply) => {
    pending.get(request)?.(event, reply)
  })
  ipcMain.handle('reportLogs', async (event): Promise<Snapshot> => {
    const origin = source(event)
    if (!origin.connected() || origin.target.platform === 'ios') return 'unavailable'
    return requestReportLogs(event.sender, event.senderFrame, origin.target.key,
      origin.backend ? 'Logcat' : 'HiLog', stream => matches(origin, stream))
  })
}
