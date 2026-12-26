// SPDX-License-Identifier: MIT
import type { McpSetup } from '../../common/automation/mcp'
import type { AutomationRequest, AutomationContext, AutomationResult } from '../../common/automation/protocol'
import type { AutomationSessions } from './sessions'

export function isWorkflowClient(id: string) {
  return /^phone\.workflow\.[a-f0-9-]{36}$/.test(id)
}
export function isPhoneClient(id: string) {
  return /^phone\.[a-f0-9-]{36}$/.test(id) || isWorkflowClient(id)
}

// Phone clients use process-scoped identities. If a host kills the adapter
// without closing stdin, release only its own leases after inactivity.
// Existing CLI/full MCP identities keep their original persistent semantics.
export function trackAutomation(
  execute: (value: AutomationRequest, context: AutomationContext) => Promise<AutomationResult>,
  sessions: Pick<AutomationSessions, 'leases' | 'releaseLease'>,
  idleMs = 120000,
) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const activity: McpSetup['activity'] = []
  function schedule(clientId: string) {
    clearTimeout(timers.get(clientId))
    timers.delete(clientId)
    const leases = sessions.leases(clientId)
    if (!leases.length) return
    const timer = setTimeout(() => {
      timers.delete(clientId)
      const c = { clientId, signal: new AbortController().signal, deadline: Date.now() + 17000 }
      for (const { leaseId } of leases) {
        void sessions.releaseLease(leaseId, c).catch(() => {
          activity.unshift({ operation: 'sessions.release', time: Date.now(), ok: false })
          activity.length = Math.min(activity.length, 30)
        })
      }
    }, idleMs)
    timer.unref()
    timers.set(clientId, timer)
  }
  async function dispatch(request: AutomationRequest, c: AutomationContext) {
    const phone = isPhoneClient(c.clientId)
    if (phone) {
      clearTimeout(timers.get(c.clientId))
      timers.delete(c.clientId)
    }
    try {
      const result = await execute(request, c)
      // Intentionally exclude identifiers, arguments, text, screenshots and logs.
      if (
        !['doctor', 'schema', 'service.status', 'sessions.get', 'sessions.wait'].includes(request.operation)
      ) {
        activity.unshift({ operation: request.operation, time: Date.now(), ok: result.ok })
        activity.length = Math.min(activity.length, 30)
      }
      return result
    } finally {
      if (phone) schedule(c.clientId)
    }
  }
  return { dispatch, activity }
}
