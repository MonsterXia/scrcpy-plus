// SPDX-License-Identifier: MIT
import type { ITarget, MirrorSession } from 'common/types'
import { matchMember, memberKey, validIds, type RestoreRequest, type RestoreResult } from 'common/mirrorGroup'

interface Operations {
  current: (key: string) => ITarget | undefined
  sessions: () => MirrorSession[]
  start: (key: string) => Promise<void>
  layout: (keys: string[]) => void
}

// Recheck the exact confirmed members in the main process. No fallback to
// another selected device and no reopening a waiting, failed or closing window.
export async function restoreGroup(request: RestoreRequest, ops: Operations): Promise<RestoreResult> {
  if (!request || !['merged', 'independent'].includes(request.layout) ||
      (request.paneLayout !== undefined && (request.layout !== 'merged' ||
        !['row', 'column', 'grid'].includes(request.paneLayout))) ||
      !Array.isArray(request.members) || !validIds(request.members.map(item => item?.id))) {
    throw new Error('Invalid mirror group')
  }
  const failed: string[] = []
  const sessions = new Map<string, string>()
  const check = (id: string) => {
    const device = ops.current(memberKey(id))
    return matchMember(id, device ? [device] : [], ops.sessions()).member
  }
  await Promise.all(request.members.map(async member => {
    const { id, generation, sessionId } = member
    const key = memberKey(id)
    const live = check(id)
    if (!live || live.generation !== generation || live.sessionId !== sessionId) {
      failed.push(id)
      return
    }
    try {
      // Both backends register the window synchronously, before asynchronous
      // first-frame preparation. Only that session can join this layout.
      const started = sessionId ? undefined : ops.start(key)
      const opened = sessionId || check(id)?.sessionId
      await started
      if (opened) sessions.set(id, opened)
      else failed.push(id)
    } catch {
      failed.push(id)
    }
  }))
  const keys: string[] = []
  for (const { id, generation } of request.members) {
    if (!sessions.has(id)) continue
    const live = check(id)
    if (live && live.generation === generation && live.sessionId === sessions.get(id)) keys.push(memberKey(id))
    else failed.push(id)
  }
  if (keys.length) {
    try { ops.layout(keys) }
    catch { return { failed, layoutFailed: true } }
  }
  return { failed, layoutFailed: false }
}
