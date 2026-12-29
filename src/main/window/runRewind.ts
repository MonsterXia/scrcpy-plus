// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { ITarget } from '../../common/types'
import type { RewindFrameResult } from '../../common/runRewind'
import { workflowConnection } from '../../common/automation/workflowRetry'
import type { PinRewind } from '../automation/runRewinds'
import { mirrorOwner } from 'share/main/lib/window'

interface Source {
  device: string
  connection: string
  sender: WebContents
  valid(): boolean
  signal: AbortSignal
}

const sources = new Map<string, Source>()
const pending = new Map<string, (event: IpcMainInvokeEvent, reply: RewindFrameResult) => boolean>()

export function registerRunRewind() {
  ipcMain.handle('replyRunRewind', (event, id: string, result: RewindFrameResult) =>
    pending.get(id)?.(event, result) ?? false)
}

export function offerRunRewind(sender: WebContents, target: ITarget, token: string,
  session?: Pick<Source, 'valid' | 'signal'>) {
  const binding = workflowConnection([target], target.key)
  if (!session || !binding || binding.status === 'conflict' || session.signal.aborted) return
  sources.set(token, { sender, device: target.key, connection: binding.connection, ...session })
  session.signal.addEventListener('abort', () => sources.delete(token), { once: true })
}

// Return an opaque reference to the exact opt-in. Never keep the WebContents
// alive through the workflow result, or look up a replacement by device name.
export const pinRunRewind: PinRewind = device => {
  const matches = [...sources].filter(([, item]) => item.device === device && item.valid())
  if (matches.length !== 1) return
  const [token, { connection }] = matches[0]
  return { connection, show: (at, signal) => show(token, at, signal) }
}

async function show(token: string, at: number, signal: AbortSignal): Promise<RewindFrameResult> {
  const source = sources.get(token)
  if (signal.aborted || !source?.valid()) return { status: 'expired' }
  const { sender } = source
  const doc = sender.mainFrame
  const request = randomUUID()
  const result = Promise.withResolvers<RewindFrameResult>()
  const current = () => !signal.aborted && !source.signal.aborted && source.valid() &&
    !sender.isDestroyed() && sender.mainFrame === doc
  // The same deadline covers the renderer's decode and focusing a merged tile.
  const stop = Promise.withResolvers<'expired' | 'failed'>()
  const expire = () => stop.resolve('expired')
  const timer = setTimeout(() => stop.resolve('failed'), 2500)
  pending.set(request, (event, reply) => {
    if (sender !== event.sender || doc !== event.senderFrame || !current()) return false
    pending.delete(request)
    if (reply?.status === 'shown' && Number.isSafeInteger(reply.delta) && Math.abs(reply.delta) <= 30000) {
      result.resolve({ status: 'shown', delta: reply.delta })
      return true
    }
    const status = reply?.status
    result.resolve({ status: status === 'empty' || status === 'outside' || status === 'unknown' ||
      status === 'expired' ? status : 'failed' })
    return false
  })
  signal.addEventListener('abort', expire, { once: true })
  source.signal.addEventListener('abort', expire, { once: true })
  let displayed = false
  const dismiss = () => {
    signal.removeEventListener('abort', dismiss)
    source.signal.removeEventListener('abort', dismiss)
    if (!sender.isDestroyed() && sender.mainFrame === doc) doc.send('dismissRunRewind', request)
  }
  try {
    doc.send('showRunRewind', request, token, at)
    const reply = await Promise.race([result.promise, stop.promise])
    if (typeof reply === 'string') return { status: reply }
    if (!current()) return { status: 'expired' }
    if (reply.status === 'shown') {
      const win = mirrorOwner(sender)
      if (!win) return { status: 'expired' }
      if (win.focusMirrorTile) {
        const stopped = await Promise.race([win.focusMirrorTile(), stop.promise])
        if (stopped) return { status: stopped }
      } else {
        if (win.isMinimized()) win.restore()
        win.show()
        sender.focus()
      }
      if (!current()) return { status: 'expired' }
      displayed = true
      signal.addEventListener('abort', dismiss, { once: true })
      source.signal.addEventListener('abort', dismiss, { once: true })
    }
    return reply
  } finally {
    clearTimeout(timer)
    pending.delete(request)
    signal.removeEventListener('abort', expire)
    source.signal.removeEventListener('abort', expire)
    if (!displayed) dismiss()
  }
}
