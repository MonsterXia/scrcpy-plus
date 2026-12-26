// SPDX-License-Identifier: MIT
import type { ComparisonFrame } from '../../common/automation/frames'
import { AutomationFault, isRecord } from '../../common/automation/protocol'
import type { AutomationController } from './controller'

export class MirrorComparison {
  private pending = new Map<string, AbortController>()
  constructor(private controller: Pick<AutomationController, 'compare'>) {}

  reset() {
    for (const call of this.pending.values()) call.abort()
    this.pending.clear()
  }

  async handle(value: unknown): Promise<ComparisonFrame> {
    if (!isRecord(value) || typeof value.requestId !== 'string' || !value.requestId || value.requestId.length > 64)
      throw Error('Invalid comparison request')
    const { command, requestId, deviceKey, mirrorId } = value
    if (command === 'cancel') {
      this.pending.get(requestId)?.abort()
      return { status: 'cancelled' }
    }
    if (command !== 'capture' || typeof deviceKey !== 'string' || typeof mirrorId !== 'string' ||
        this.pending.has(requestId) || this.pending.size >= 3) return { status: 'unavailable' }
    const call = new AbortController()
    this.pending.set(requestId, call)
    try {
      const result = await this.controller.compare(deviceKey, mirrorId, {
        clientId: 'desktop-comparison', signal: call.signal, deadline: Date.now() + 5000,
      })
      return call.signal.aborted ? { status: 'cancelled' } : { status: 'captured', ...result }
    } catch (error) {
      if (call.signal.aborted) return { status: 'cancelled' }
      if (error instanceof AutomationFault) {
        if (error.code === 'NOT_FOUND') return { status: 'disconnected' }
        if (error.code === 'TIMEOUT') return { status: 'timeout' }
      }
      return { status: 'unavailable' }
    } finally {
      if (this.pending.get(requestId) === call) this.pending.delete(requestId)
    }
  }
}
