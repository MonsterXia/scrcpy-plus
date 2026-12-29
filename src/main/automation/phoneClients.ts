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
    // HTTP can override a handler's result (deadline, active transfer or
    // encoding error). Record its decision once, even for a hung handler.
    const { onServiceReceipt, ...context } = c
    if (entry) onServiceReceipt?.(entry.finish)
    const direct = onServiceReceipt ? undefined : entry
    const abort = () => direct?.finish(undefined, {
      code: c.signal.reason?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED',
      outcome: c.signal.reason?.outcome,
    })
    if (direct && c.signal?.aborted) abort()
    else if (direct) c.signal?.addEventListener('abort', abort, { once: true })
    try {
      if (entry) context.reportActivityFrame = entry.reportActivityFrame
      const result = await execute(request, context)
      direct?.finish(result)
      return result
    } catch (error) {
      direct?.finish(undefined, error)
      throw error
    } finally {
      if (direct) c.signal?.removeEventListener('abort', abort)
      if (phone) schedule(c.clientId, generation)
    }
  }
  return { dispatch, activity: log.entries, clearActivity: () => log.clear() }
}
