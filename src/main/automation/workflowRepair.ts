// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { createPhoneIdentity } from '../../automation/clientIdentity'
import { phoneControlLayout, recordableTarget, type PhoneLayout } from '../../automation/phoneLayout'
import type { PhoneRequest } from '../../automation/phoneSession'
import type { WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import { phonePlatforms } from '../../common/automation/phone'
import { AutomationFault, checkContext, invalid, isRecord } from '../../common/automation/protocol'
import { Recording } from '../../common/automation/recording'
import { parseWorkflow, type WorkflowReport, type WorkflowRun } from '../../common/automation/workflow'
import { missingLocator, type RepairPreview, type RepairTarget } from '../../common/automation/workflowRepair'
import { workflowIdentity } from '../../common/automation/workflowRetry'
import { scriptVersion } from './workflowHistory'
import { workflowLibrary, type LibraryStore } from './workflowLibrary'

interface Failure {
  device: string
  identity: string
  index: number
  original: RepairTarget
}

interface Candidate {
  label: string
  role: string
  fingerprint: string
}

interface Preview {
  failure: Failure
  choices: Map<string, Candidate>
  abort: AbortController
  expiresAt: number
  timer?: NodeJS.Timeout
  busy: boolean
}

function unavailable(): never {
  throw new AutomationFault('UNAVAILABLE', 'Cannot confirm the missing control on this screen')
}

function stale(): never {
  throw new AutomationFault('NOT_FOUND', 'Repair preview or device changed')
}

function candidates(layout: PhoneLayout, failure: Failure, sensitive: (text: string) => boolean) {
  if (!layout.regions || layout.truncated || !layout.hitboxes) unavailable()
  if (layout.platform === 'android' && layout.rotation === undefined) unavailable()
  const { original, device } = failure
  // Include disabled, hidden and co-located controls, even across roles.
  const counts = new Map<string, number>()
  for (const node of layout.regions) counts.set(node.label, (counts.get(node.label) ?? 0) + 1)
  if ('label' in original) {
    if (counts.has(original.label) || layout.text.includes(original.label)) unavailable()
  } else if (!layout.android || layout.android.target !== undefined) unavailable()

  const result: Candidate[] = []
  for (const [index, node] of layout.controls.entries()) {
    if (counts.get(node.label) !== 1 || node.duplicateLabel) continue
    if ('role' in original && original.role !== node.role) continue
    if ('resourceId' in original && !node.key.startsWith(original.resourceId.split(':')[0] + '/')) continue
    // Check at display resolution here. A later explicit run still validates
    // against its own fresh frame and hitboxes before dispatching input.
    const target = recordableTarget(layout, layout, index, device)
    if (!target || sensitive(target.label)) continue
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([layout.width, layout.height, layout.rotation, node.key, node.bounds]))
      .digest('hex')
    result.push({ ...target, fingerprint })
    if (result.length === 8) break
  }
  return result
}

export class WorkflowRepair {
  private previous?: { id: number; version: string; failures: Map<number, Failure>; filter: Recording }
  private pending?: Preview

  constructor(private call: PhoneRequest, private store: LibraryStore) {}

  private discard() {
    const pending = this.pending
    this.pending = undefined
    if (pending) {
      clearTimeout(pending.timer)
      pending.abort.abort()
    }
  }

  clear() {
    this.discard()
    this.previous = undefined
  }

  capture(run: WorkflowRun, report: WorkflowReport, info: WorkflowRunInfo, missing: ReadonlySet<number>) {
    this.clear()
    const failures = new Map<number, Failure>()
    report.results.forEach((row, index) => {
      if (!missing.has(index)) return
      const locator = missingLocator(row, run.script)
      const matches = info.eligible.filter(entry => entry.device === row.device)
      if (locator && matches.length === 1 && matches[0].identity)
        failures.set(index, { ...locator, device: row.device, identity: matches[0].identity })
    })
    if (!failures.size) return
    // Keep only per-run input tags and the validated script digest, never
    // bindings, screen data or a device lease from the failed execution.
    const filter = new Recording()
    // A shared screen can echo another device's input as well as its own.
    for (const bindings of run.variablesByDevice?.values() ?? [run.variables])
      for (const value of Object.values(bindings)) filter.excludeInput(value)
    this.previous = { id: info.id, version: scriptVersion(run.script), failures, filter }
    return [...failures.keys()]
  }

  private lookup(value: Record<string, unknown>) {
    const previous = this.previous
    if (!previous || value.runId !== previous.id || typeof value.row !== 'number') stale()
    const failure = previous.failures.get(value.row)
    if (!failure) stale()
    return { previous, failure }
  }

  reject(value: Record<string, unknown>) {
    const { failure } = this.lookup(value)
    if (this.pending?.failure === failure) this.discard()
    return {}
  }

  private check(pending: Preview) {
    if (this.pending !== pending || Date.now() >= pending.expiresAt) stale()
  }

  private async read(pending: Preview, filter: Recording) {
    this.check(pending)
    const { failure } = pending
    const { device, identity, original } = failure
    const context = {
      ...createPhoneIdentity('workflow'),
      deadline: Date.now() + 15000,
      signal: pending.abort.signal,
    }
    const read = async (operation: 'devices.list' | 'apps.top' | 'layout.dump', params: Record<string, unknown>) => {
      checkContext(context)
      const result = await this.call(operation, params, context).catch(error => {
        // BUSY during save is reserved for library name conflicts.
        if (isRecord(error) && error.code === 'BUSY') unavailable()
        throw error
      })
      checkContext(context)
      return result
    }
    const confirm = async () => {
      const inventory = await read('devices.list', {})
      if (!isRecord(inventory) || !Array.isArray(inventory.devices) ||
          workflowIdentity(inventory.devices, device) !== identity) stale()
      return inventory.devices.find(item => isRecord(item) && item.key === device)
    }
    const target = await confirm()
    const platform = phonePlatforms.find(item => item === target.platform)
    if (!platform) unavailable()
    const identifiers = [device, target.connectionId, target.name, target.model, target.brand]
      .filter((item): item is string => typeof item === 'string' && !!item.trim())
      .map(item => item.normalize('NFKC').toLowerCase())
    const sensitive = (text: string) => {
      const value = text.normalize('NFKC').toLowerCase()
      return filter.echoesInput(text) ||
        identifiers.some(id => value === id || (id.length >= 4 && value.includes(id)))
    }
    if (Object.values(original).some(sensitive)) unavailable()
    const resource = 'resourceId' in original ? original.resourceId : undefined
    const foreground = async () => {
      if (!resource) return
      if (platform !== 'android') unavailable()
      const app = await read('apps.top', { device })
      if (!isRecord(app) || app.name !== resource.split(':')[0]) unavailable()
    }
    await foreground()
    const data = await read('layout.dump', { device, withDisplay: true })
    await foreground()
    await confirm()
    let layout: PhoneLayout
    try {
      layout = phoneControlLayout(platform, data, resource)
    } catch {
      unavailable()
    }
    return candidates(layout, failure, sensitive)
  }

  async preview(value: Record<string, unknown>): Promise<{ repair: RepairPreview }> {
    const { previous, failure } = this.lookup(value)
    if (this.pending?.busy) throw new AutomationFault('BUSY', 'Repair in progress')
    this.discard()
    if (scriptVersion(parseWorkflow(value.script)) !== previous.version) invalid()
    const pending: Preview = {
      failure, choices: new Map(), busy: true, abort: new AbortController(), expiresAt: Infinity,
    }
    this.pending = pending
    try {
      const available = await this.read(pending, previous.filter)
      this.check(pending)
      const choices = available.map(candidate => {
        const id = randomUUID()
        pending.choices.set(id, candidate)
        return { id, label: candidate.label, role: candidate.role }
      })
      pending.busy = false
      const lifetime = 2 * 60 * 1000
      pending.expiresAt = Date.now() + lifetime
      pending.timer = setTimeout(() => {
        if (this.pending === pending) this.discard()
      }, lifetime).unref()
      return { repair: { index: failure.index, original: { ...failure.original }, choices, expiresAt: pending.expiresAt } }
    } catch (error) {
      if (this.pending === pending) this.discard()
      throw error
    }
  }

  async save(value: Record<string, unknown>) {
    const { previous, failure } = this.lookup(value)
    const pending = this.pending
    if (!pending || pending.failure !== failure || typeof value.id !== 'string') stale()
    if (pending.busy) unavailable()
    const selected = pending.choices.get(value.id)
    if (!selected) stale()
    pending.busy = true
    try {
      const script = parseWorkflow(value.script)
      if (scriptVersion(script) !== previous.version) invalid()
      const current = await this.read(pending, previous.filter)
      this.check(pending)
      if (!current.some(item => item.label === selected.label && item.role === selected.role &&
          item.fingerprint === selected.fingerprint)) stale()
      const steps = script.steps.map((step, index) => {
        if (index + 1 !== failure.index) return step
        const updated: Record<string, unknown> = { ...step, label: selected.label, role: selected.role }
        delete updated.resourceId
        return updated
      })
      // Use the library's create-only path. It validates the complete copy
      // against the current schema and checks for conflicts before writing.
      const { saved } = workflowLibrary(this.store, { command: 'save', name: value.name, script: { ...script, steps } })
      this.discard()
      return { saved }
    } catch (error) {
      if (error instanceof AutomationFault && error.code === 'BUSY') pending.busy = false
      else if (this.pending === pending) this.discard()
      throw error
    }
  }
}
