// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { callAutomation } from '../cli/client'
import { AutomationFault, checkContext } from '../common/automation/protocol'
import type { PhoneRequest } from './phoneSession'

export function phoneClient(profilePath: string): PhoneRequest {
  return async (operation, params, c) => {
    checkContext(c)
    const timeoutMs = Math.max(1, c.deadline - Date.now())
    const result = await callAutomation(
      {
        apiVersion: 1,
        requestId: randomUUID(),
        clientId: c.clientId,
        operation,
        params,
        timeoutMs,
      },
      { profilePath, deadline: c.deadline, signal: c.signal },
    )
    if (!result.ok) {
      const { code, message, outcome, retryable } = result.error
      throw new AutomationFault(code, message, outcome, retryable)
    }
    return result.data
  }
}
