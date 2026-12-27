// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { AutomationContext, ClientRole } from '../common/automation/protocol'

export type PhoneRole = Exclude<ClientRole, 'persistent'>
export type ClientIdentity = Pick<AutomationContext, 'clientId' | 'clientRole'>

export function createPhoneIdentity(clientRole: PhoneRole) {
  const prefix = clientRole === 'workflow' ? 'phone.workflow.' : 'phone.'
  return { clientId: prefix + randomUUID(), clientRole }
}

// Preserve the v1 spelling, including existing clients' UUID validation.
// Roles describe lease lifetime and input arbitration. Authorization stays
// with the service's credentials and the adapter's tool allowlist.
export function resolveClientRole(clientId: string): ClientRole {
  const match = /^phone\.(workflow\.)?[a-f0-9-]{36}$/.exec(clientId)
  return !match ? 'persistent' : match[1] ? 'workflow' : 'interactive'
}

// HTTP requests and local phone contexts carry their resolved role. Local
// callers that provide just a v1 client ID follow the same policy.
export function clientRole(context: ClientIdentity) {
  return context.clientRole ?? resolveClientRole(context.clientId)
}
