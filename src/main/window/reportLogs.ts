// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { ReportLogReply, ReportLogs } from 'common/problemReport'
import { getWin } from 'share/main/lib/window'
import { matchesLogcat } from '../lib/devices/androidStreams'
import { matchesHilog } from '../lib/hdc/hilog'
import { AndroidMirror } from '../lib/devices/android'
import type { ReportSource } from './problemReport'

type Reply = ReportLogReply | 'unavailable' | 'tooLarge'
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

export function registerReportLogs(source: (event: IpcMainInvokeEvent) => ReportSource) {
  const latest = new WeakMap<WebContents, string>()
  const pending = new Map<string, (event: IpcMainInvokeEvent, reply: Reply) => void>()
  ipcMain.handle('replyReportLogs', (event, request: string, reply: Reply) => {
    pending.get(request)?.(event, reply)
  })
  ipcMain.handle('reportLogs', async (event): Promise<ReportLogs | 'unavailable' | 'tooLarge'> => {
    const origin = source(event)
    const sender = event.sender
    const frame = event.senderFrame
    const workspace = getWin('main')?.webContents
    if (!workspace || !origin.connected() || origin.target.platform === 'ios') return 'unavailable'
    const workspaceFrame = workspace.mainFrame
    const request = randomUUID()
    latest.set(sender, request)
    const response = Promise.withResolvers<Reply>()
    const timer = setTimeout(() => response.resolve('unavailable'), 2000)
    pending.set(request, (replyEvent, reply) => {
      if (replyEvent.sender === workspace && replyEvent.senderFrame === workspaceFrame)
        response.resolve(reply)
    })
    try {
      workspaceFrame.send('requestReportLogs', request, origin.target.key)
      const reply = await response.promise
      if (typeof reply === 'string') return reply
      const { stream, conditions, rows } = reply
      const valid = () => !sender.isDestroyed() && sender.mainFrame === frame &&
        !workspace.isDestroyed() && workspace.mainFrame === workspaceFrame && matches(origin, stream)
      if (latest.get(sender) !== request || !valid()) return 'unavailable'
      const token = randomUUID()
      owners.set(sender, { token, valid })
      return { token, source: origin.backend ? 'Logcat' : 'HiLog', conditions, rows }
    } finally {
      clearTimeout(timer)
      pending.delete(request)
    }
  })
}
