// SPDX-License-Identifier: MIT
import { ActivityLog } from './activity'
import type { AutomationRequest, AutomationContext, AutomationResult } from '../../common/automation/protocol'
import type { AutomationSessions } from './sessions'
import { clientRole } from '../../automation/clientIdentity'

// Phone clients use process-scoped identities. If a host kills the adapter
// without closing stdin, release only its own leases after inactivity.
// Existing CLI/full MCP identities keep their original persistent semantics.
export function trackAutomation(
  execute: (value: AutomationRequest, context: AutomationContext) => Promise<AutomationResult>,
  sessions: Pick<AutomationSessions, 'get' | 'leases' | 'releaseLease'>,
  idleMs = 120000,
) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const log = new ActivityLog()
  function schedule(clientId: string, generation: number) {
    clearTimeout(timers.get(clientId))
    timers.delete(clientId)
    const leases = sessions.leases(clientId).map(({ leaseId, sessionId }) => ({
      leaseId, onFailure: log.cleanupFailure(generation, sessionId),
    }))
    if (!leases.length) return
    const timer = setTimeout(() => {
      timers.delete(clientId)
      const c = { clientId, signal: new AbortController().signal, deadline: Date.now() + 17000 }
      for (const { leaseId, onFailure } of leases) {
        void sessions.releaseLease(leaseId, c).catch(onFailure)
      }
    }, idleMs)
    timer.unref()
    timers.set(clientId, timer)
  }
  async function dispatch(request: AutomationRequest, c: AutomationContext) {
    const phone = clientRole(c) !== 'persistent'
    if (phone) {
      clearTimeout(timers.get(c.clientId))
      timers.delete(c.clientId)
    }
    const generation = log.generation
    const entry = log.begin(request, c, sessions)
    // A transport timeout can precede a late backend response. Keep the
    // first receipt and do not turn an interrupted request into a success.
    const abort = () => entry?.finish(undefined, { code: c.signal.reason?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED' })
    if (c.signal?.aborted) abort()
    else c.signal?.addEventListener('abort', abort, { once: true })
    try {
      const result = await execute(request, entry ? { ...c, reportActivityFrame: entry.reportActivityFrame } : c)
      entry?.finish(result)
      return result
    } catch (error) {
      entry?.finish(undefined, error)
      throw error
    } finally {
      c.signal?.removeEventListener('abort', abort)
      if (phone) schedule(c.clientId, generation)
    }
  }
  return { dispatch, activity: log.entries, clearActivity: () => log.clear() }
}
