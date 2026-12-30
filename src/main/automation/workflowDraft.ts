// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { McpAccess } from '../../common/automation/mcp'
import {
  AutomationFault,
  invalid,
  transportOperations,
  validateParameters,
} from '../../common/automation/protocol'
import {
  parseDraft,
  type WorkflowDraft,
} from '../../common/automation/workflowDraft'

const maxDrafts = 8
const lifetime = 15 * 60 * 1000

interface Pending {
  clientId: string
  draft: WorkflowDraft
  timer: NodeJS.Timeout
}

export class WorkflowDrafts {
  private pending = new Map<string, Pending>()

  constructor(private access: () => readonly McpAccess[] = () => []) {}

  private expire() {
    const now = Date.now()
    for (const [id, entry] of this.pending) {
      if (entry.draft.expiresAt <= now) this.remove(id)
    }
  }

  submit(params: Record<string, unknown>, clientId: string) {
    validateParameters(transportOperations['workflow.draft'], params)
    const { script, input, launch } = params
    if (!clientId) invalid()
    const current = this.access()
    if (!current.includes('view'))
      throw new AutomationFault('UNAUTHORIZED', 'Drafts disabled')
    const allow: McpAccess[] = ['view']
    if (input && current.includes('input')) allow.push('input')
    if (launch && current.includes('launch')) allow.push('launch')
    let value: unknown
    try {
      value = JSON.parse(script as string)
    } catch {
      invalid('Expected a JSON workflow')
    }
    const parsed = parseDraft(value, allow)
    this.expire()
    if (
      this.pending.size >= maxDrafts ||
      Array.from(this.pending.values()).some(
        (entry) => entry.clientId === clientId
      )
    )
      throw new AutomationFault(
        'BUSY',
        'Review pending drafts in the desktop app first'
      )
    const id = randomUUID()
    const draft: WorkflowDraft = {
      id,
      // Provenance is a display hint only. It grants no additional access.
      ...(params.source === 'recording' && { source: params.source }),
      script: parsed,
      allow,
      expiresAt: Date.now() + lifetime,
    }
    const timer = setTimeout(() => this.remove(id), lifetime).unref()
    this.pending.set(id, { clientId, draft, timer })
    return { pending: true as const, id }
  }

  get size() {
    this.expire()
    return this.pending.size
  }

  list(): WorkflowDraft[] {
    this.expire()
    const current = this.access()
    return Array.from(this.pending.values(), ({ draft }) => ({
      ...draft,
      // Neither new client grants nor relaxed desktop settings can elevate
      // the rights attached to an existing proposal.
      allow: current.includes('view')
        ? draft.allow.filter((grant) => current.includes(grant))
        : [],
    }))
  }

  get(id: unknown) {
    if (typeof id !== 'string') invalid()
    const draft = this.list().find((item) => item.id === id)
    if (!draft) throw new AutomationFault('NOT_FOUND', 'Draft unavailable')
    return draft
  }

  remove(id: string) {
    clearTimeout(this.pending.get(id)?.timer)
    this.pending.delete(id)
  }

  clear() {
    for (const id of this.pending.keys()) this.remove(id)
  }
}
