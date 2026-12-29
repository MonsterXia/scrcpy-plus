// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { AutomationFault, checkContext, type AutomationContext } from '../common/automation/protocol'
import type { WaitReason } from '../common/automation/workflow'
import type { ControlSelector } from '../common/automation/workflowProject'
import type { PhoneLayout } from './phoneLayout'
import { mappedRegions } from './phoneSteps'

export class WaitFailure extends AutomationFault {
  constructor(readonly waitReason: WaitReason) {
    const missing = waitReason === 'unmapped' || waitReason === 'disconnected'
    super(missing ? 'NOT_FOUND' : 'TIMEOUT', (missing ? 'Cannot wait: ' : 'Wait timed out: ') + waitReason)
  }
}

export function clickableIndex(layout: PhoneLayout, selector: ControlSelector): number | WaitReason {
  let node
  if ('resourceId' in selector) {
    if (layout.android?.id !== selector.resourceId) return 'incomplete'
    node = layout.android.target
    if (!node) return 'missing'
    if (node === 'ambiguous') return 'ambiguous'
    if (node === 'unavailable') return layout.android.unavailableReason ?? 'unreachable'
  } else {
    const matches = mappedRegions(layout, selector)
    if (!matches) return 'incomplete'
    if (!matches.length) return 'missing'
    if (matches.length !== 1) return 'ambiguous'
    node = matches[0]
  }
  if (node.duplicate) return 'ambiguous'
  if (node.hidden) return 'hidden'
  if (!node.enabled) return 'disabled'
  if (node.availabilityUnknown) return 'incomplete'
  const index = layout.controls.indexOf(node)
  return index < 0 || !node.actionable ? 'unreachable' : index
}

// One read at a time, bounded by both deadlines. A late result can never
// release the next step, even if a device adapter ignores its abort signal.
export async function waitForPage(
  context: AutomationContext,
  sample: (c: AutomationContext) => Promise<WaitReason | { screen?: Record<string, unknown> }>,
  confirm: (c: AutomationContext) => Promise<void>,
) {
  let reason: WaitReason = 'read-failed'
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(new WaitFailure(reason)), Math.max(1, context.deadline - Date.now()))
  const signal = AbortSignal.any([context.signal, timeout.signal])
  const c = { ...context, signal }
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  try {
    for (;;) {
      checkContext(c)
      const result = await Promise.race([sample(c).catch(error => {
        if (error instanceof AutomationFault && error.outcome === 'not-started' &&
            (error.code === 'UNAVAILABLE' || error.code === 'TIMEOUT')) return 'read-failed' as const
        throw error
      }), stopped])
      checkContext(c)
      if (typeof result === 'string') reason = result
      await Promise.race([confirm(c), stopped])
      checkContext(c)
      if (typeof result !== 'string') return result.screen
      await delay(Math.min(400, Math.max(1, c.deadline - Date.now())), undefined, { signal })
    }
  } catch (error) {
    if (context.signal.aborted) checkContext(context)
    if (error instanceof WaitFailure) throw error
    if (error instanceof AutomationFault && error.code === 'NOT_FOUND') throw new WaitFailure('disconnected')
    if (signal.aborted || Date.now() >= c.deadline || (error instanceof AutomationFault && error.code === 'TIMEOUT'))
      throw new WaitFailure(reason)
    throw error
  } finally {
    clearTimeout(timer)
  }
}
