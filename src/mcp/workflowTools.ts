// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import descriptions from '../common/automation/descriptions.json'
import { workflowTools, type McpPolicy } from '../common/automation/mcp'
import { AutomationFault, invalid, transportOperations, validateParameters } from '../common/automation/protocol'
import { Recording } from '../common/automation/recording'
import { projectSchema } from '../common/automation/workflowProject'
import { reproductionSchema } from '../common/automation/reproduction'
import {
  maxDevices,
  maxParallel,
  maxSteps,
  parseDevices,
  parseRun,
  stepSchema,
  variablePattern,
  type Workflow,
} from '../common/automation/workflow'
import { parseDraft } from '../common/automation/workflowDraft'
import { workflowEmulatorSerial } from '../common/automation/workflowEmulator'
import { findingsSchema, parseFindings } from '../common/automation/reviewFindings'
import { analysisSchema, parseAnalysis } from '../common/automation/failureAnalysis'
import { createPhoneIdentity } from '../automation/clientIdentity'
import { PhoneController } from '../automation/phone'
import type { annotateFrame } from './phoneImage'
import type { PhoneRequest } from '../automation/phoneSession'
import { phoneTools, validatePhoneTool } from './phoneTools'
import { runParallelStep, runWorkflow } from '../automation/workflowRunner'

const recordTool = {
  description: descriptions.phone_record,
  readOnly: false,
  parameters: {
    command: { type: 'string', enum: ['start', 'status', 'stop', 'cancel', 'submit'] },
    device: { type: 'string', minLength: 1, maxLength: 1024 },
    preferLabels: { type: 'boolean' },
    recordingId: { type: 'string', minLength: 1, maxLength: 128 },
  },
  required: ['command'],
} as const
const review = transportOperations['workflow.review']
const analysis = transportOperations['workflow.analysis']
const exploration = transportOperations['workflow.explore']
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
function checkInteractiveDevices(devices: string[]) {
  if (devices.some(workflowEmulatorSerial)) invalid('Local Android emulators require phone_test or phone_replay')
}

export function automationTools(policy: McpPolicy) {
  const step = stepSchema(policy.allow)
  const steps = { type: 'array', minItems: 1, maxItems: maxSteps, items: step }
  const batch = {
    devices: {
      type: 'array',
      minItems: 1,
      maxItems: maxDevices,
      uniqueItems: true,
      items: recordTool.parameters.device,
    },
    parallelism: { type: 'integer', minimum: 1, maximum: maxParallel },
    image: { type: 'boolean' },
    variables: {
      type: 'object',
      propertyNames: { pattern: variablePattern },
      maxProperties: maxSteps,
      additionalProperties: { type: 'string', minLength: 1, maxLength: 16384 },
    },
  }
  const workflow = { ...batch, requireAssertions: { type: 'boolean' },
    ...(policy.allow.includes('launch') && { linkConfirmed: { type: 'boolean' } }) }
  const recording = {
    type: 'object',
    required: ['version', 'steps'],
    additionalProperties: false,
    properties: {
      version: { type: 'integer', enum: [1] }, steps, project: projectSchema,
      reproduction: reproductionSchema(maxSteps),
    },
  }
  return {
    ...Object.fromEntries(
      Object.entries(phoneTools).map(([name, def]) => [
        name,
        name === 'phone_list' ? {
          ...def,
          description: def.description + ' Local Android emulators appear separately in workflowEmulators. Use their full device keys only in phone_test or phone_replay. Reselect after a disconnect.',
        } : { ...def, required: ['device', ...def.required] },
      ]),
    ),
    phone_record: recordTool,
    phone_explore: {
      description: exploration.description,
      readOnly: exploration.readOnly,
      parameters: {
        command: exploration.parameters.command,
        ticket: { ...exploration.parameters.ticket, pattern: uuidPattern.source },
        action: { ...exploration.parameters.action, enum: ['catalog', 'detail', 'home'] },
      },
      required: ['command'],
    },
    phone_draft: {
      description: descriptions.phone_draft,
      readOnly: false,
      parameters: { script: recording },
      required: ['script'],
    },
    phone_review: {
      description: review.description,
      readOnly: review.readOnly,
      parameters: {
        command: review.parameters.command,
        frame: review.parameters.frame,
        reviewId: { ...review.parameters.reviewId, pattern: uuidPattern.source },
        findings: findingsSchema,
      },
      required: ['command'],
    },
    phone_analyze_failure: {
      description: analysis.description,
      readOnly: analysis.readOnly,
      parameters: {
        command: analysis.parameters.command,
        analysisId: { ...analysis.parameters.analysisId, pattern: uuidPattern.source },
        analysis: analysisSchema,
      },
      required: ['command'],
    },
    phone_parallel: {
      description: descriptions.phone_parallel,
      readOnly: false,
      parameters: { ...batch, step: stepSchema(policy.allow, false) },
      required: ['devices', 'step'],
    },
    phone_test: {
      description: descriptions.phone_test,
      readOnly: false,
      parameters: { ...workflow, steps, project: projectSchema },
      required: ['devices', 'steps'],
    },
    phone_replay: {
      description: descriptions.phone_replay,
      readOnly: false,
      parameters: { ...workflow, recording },
      required: ['devices'],
    },
  }
}

type Start = (deadline: number, signal: AbortSignal) => Promise<void>
interface Submission {
  id: string
  expiresAt: number
  state: 'ready' | 'sending' | 'sent' | 'unknown'
}
export class PhoneAutomation {
  private readonly draftIdentity = createPhoneIdentity('workflow')
  // Neither a public client name nor a draft identifier can claim a review.
  private readonly reviewIdentity = createPhoneIdentity('workflow')
  private readonly reviewNonce = randomUUID()
  private readonly analysisIdentity = createPhoneIdentity('workflow')
  private readonly analysisNonce = randomUUID()
  private readonly explorationIdentity = createPhoneIdentity('workflow')
  private readonly explorationNonce = randomUUID()
  private connection?: 'ordinary' | 'exploration'
  private readingAnalysis = false
  private analysisOnly = false
  private readonly ids = { next: 1 }
  private readonly phones = new Map<string, PhoneController>()
  private readonly busy = new Set<string>()
  private readonly discovery: PhoneController
  private active?: { device: string; recorder: Recording }
  private last?: Workflow
  // Submission expires independently of the existing in-memory replay shortcut.
  private submission?: Submission | 'empty' | 'truncated' | 'cancelled' | 'input-echo'
  private readonly shutdown = new AbortController()

  constructor(
    private call: PhoneRequest,
    private policy: McpPolicy,
    private annotate: typeof annotateFrame,
    private start: Start,
  ) {
    this.discovery = new PhoneController(call, policy.platforms, { workflowPreview: true })
  }

  private controller(device: string) {
    if (this.shutdown.signal.aborted) throw new AutomationFault('CANCELLED', 'Connection closed')
    const current = this.phones.get(device)
    if (current) return current
    if (this.phones.size >= maxDevices) {
      const idle = [...this.phones.keys()].find((key) => !this.busy.has(key))
      if (!idle) throw new AutomationFault('BUSY', 'Too many active devices')
      this.discard(idle)
    }
    const phone = new PhoneController(this.call, this.policy.platforms, {
      annotate: this.annotate,
      ids: this.ids,
      onIdle: () => {
        if (this.phones.get(device) === phone) this.phones.delete(device)
      },
    })
    this.phones.set(device, phone)
    return phone
  }
  private discard(device: string) {
    this.phones.get(device)?.close()
    this.phones.delete(device)
  }
  close() {
    if (this.shutdown.signal.aborted) return
    this.shutdown.abort()
    // A killed adapter may never get here. The desktop also expires the grant.
    if (this.connection === 'exploration') {
      void this.call('workflow.explore', {
        command: 'stop', nonce: this.explorationNonce, platforms: JSON.stringify(this.policy.platforms),
      }, {
        ...this.explorationIdentity, deadline: Date.now() + 2000, signal: new AbortController().signal,
      }).catch(() => {})
    }
    this.active = this.last = this.submission = undefined
    this.discovery.close()
    for (const device of this.phones.keys()) this.discard(device)
  }

  private deliver(script: unknown, timeout: unknown, signal: AbortSignal, source?: 'recording') {
    const { allow } = this.policy
    const draft = {
      script: JSON.stringify(parseDraft(script, allow)),
      input: allow.includes('input'),
      launch: allow.includes('launch'),
      ...(source && { source }),
    }
    const duration = validateParameters(transportOperations['workflow.draft'], draft, timeout)
    // Never start the desktop or acquire a device lease to deliver a draft.
    return this.call('workflow.draft', draft, {
      ...this.draftIdentity,
      deadline: Date.now() + duration,
      signal: AbortSignal.any([signal, this.shutdown.signal]),
    })
  }

  private explore(params: Record<string, unknown>, timeout: unknown, signal: AbortSignal) {
    const { mode, allow, platforms } = this.policy
    if (mode !== 'automation' || !allow.includes('view') || !allow.includes('input'))
      throw new AutomationFault('UNAUTHORIZED', 'Exploration requires automation view and input access')
    const { command, ticket, action } = params
    const keys = command === 'step' ? ['command', 'ticket', 'action'] : ['command']
    if (Object.keys(params).some(key => !keys.includes(key))) invalid('Unexpected exploration parameter')
    if (command === 'step' && (typeof ticket !== 'string' || !uuidPattern.test(ticket)))
      invalid('A step requires the current ticket')
    // Forward bounded action names to the desktop so an unsafe attempt
    // suspends the grant there, even if the client ignores the advertised enum.
    const request = {
      command, platforms: JSON.stringify(platforms), nonce: this.explorationNonce,
      ...(command === 'step' && { ticket, action }),
    }
    const duration = validateParameters(exploration, request, timeout)
    // Lock before the first await, including while waiting for approval.
    // Re-pairing or a lost reply must never unlock general device tools.
    this.connection = 'exploration'
    return this.call('workflow.explore', request, {
      ...this.explorationIdentity,
      deadline: Date.now() + duration,
      signal: AbortSignal.any([signal, this.shutdown.signal]),
    })
  }

  private review(params: Record<string, unknown>, timeout: unknown, signal: AbortSignal) {
    if (this.policy.mode !== 'automation' || !this.policy.allow.includes('view'))
      throw new AutomationFault('UNAUTHORIZED', 'Review requires automation view access')
    const { command, frame, reviewId, findings } = params
    const keys = command === 'read' ? ['frame'] : command === 'submit' ? ['reviewId', 'findings'] : []
    if (Object.keys(params).some((key) => key !== 'command' && !keys.includes(key)))
      invalid('Unexpected review parameter')
    if (command === 'submit' && (typeof reviewId !== 'string' || !uuidPattern.test(reviewId)))
      invalid('Submit requires the reviewId from read')
    const request = {
      command,
      platforms: JSON.stringify(this.policy.platforms),
      nonce: this.reviewNonce,
      ...(command === 'read' && { frame }),
      ...(command === 'submit' && { reviewId, findings: JSON.stringify(parseFindings(findings)) }),
    }
    const duration = validateParameters(review, request, timeout)
    return this.call('workflow.review', request, {
      ...this.reviewIdentity,
      deadline: Date.now() + duration,
      signal: AbortSignal.any([signal, this.shutdown.signal]),
    })
  }

  private async analyzeFailure(params: Record<string, unknown>, timeout: unknown, signal: AbortSignal) {
    if (this.policy.mode !== 'automation' || !this.policy.allow.includes('view'))
      throw new AutomationFault('UNAUTHORIZED', 'Analysis requires automation view access')
    const { command, analysisId } = params
    const keys = command === 'submit' ? ['command', 'analysisId', 'analysis'] : ['command']
    if (Object.keys(params).some(key => !keys.includes(key))) invalid('Unexpected analysis parameter')
    if (command === 'submit' && (typeof analysisId !== 'string' || !uuidPattern.test(analysisId)))
      invalid('Submit requires the analysisId from read')
    const request = {
      command,
      platforms: JSON.stringify(this.policy.platforms),
      nonce: this.analysisNonce,
      ...(command === 'submit' && { analysisId, analysis: JSON.stringify(parseAnalysis(params.analysis)) }),
    }
    const duration = validateParameters(analysis, request, timeout)
    if (command === 'read' && this.active) throw new AutomationFault('BUSY', 'Stop recording before analysis')
    // Prevent a concurrent recording start from stranding its stop command.
    if (command === 'read') this.readingAnalysis = true
    try {
      const result = await this.call('workflow.analysis', request, {
        ...this.analysisIdentity,
        deadline: Date.now() + duration,
        signal: AbortSignal.any([signal, this.shutdown.signal]),
      })
      // Once exposed to untrusted evidence, this connection stays isolated
      // through submission, cancellation, subsequent failures and re-pairing.
      if (command === 'read') this.analysisOnly = true
      return result
    } finally {
      if (command === 'read') this.readingAnalysis = false
    }
  }

  private async submitRecording(id: unknown, timeout: unknown, signal: AbortSignal) {
    if (!id) invalid('Submit requires recordingId from stop')
    if (this.active) throw new AutomationFault('BUSY', 'Stop recording before submitting')
    const ticket = this.submission
    if (ticket === 'empty') invalid('The stopped recording is empty')
    if (ticket === 'truncated') invalid('The stopped recording was truncated')
    if (ticket === 'input-echo') invalid('A recorded step may repeat typed input')
    if (ticket === 'cancelled') throw new AutomationFault('CANCELLED', 'Recording cancelled')
    if (!ticket || ticket.id !== id || !this.last)
      throw new AutomationFault('NOT_FOUND', 'No matching recording in this connection')
    if (ticket.expiresAt <= Date.now()) throw new AutomationFault('NOT_FOUND', 'Recording ID expired')
    if (ticket.state === 'sending') throw new AutomationFault('BUSY', 'Submission in progress')
    if (ticket.state === 'sent') throw new AutomationFault('BUSY', 'Recording already submitted')
    if (ticket.state === 'unknown')
      throw new AutomationFault('OUTCOME_UNKNOWN', 'Check the desktop for this recording', 'unknown')
    ticket.state = 'sending'
    try {
      const result = await this.deliver(this.last, timeout, signal, 'recording')
      ticket.state = 'sent'
      return result
    } catch (error) {
      // A lost acknowledgement may still have left a draft in the inbox.
      ticket.state = error instanceof AutomationFault && error.outcome === 'not-started' ? 'ready' : 'unknown'
      throw error
    }
  }

  private record(params: Record<string, unknown>, timeout: unknown, signal: AbortSignal) {
    validateParameters(recordTool, params, timeout)
    if (params.recordingId !== undefined && params.command !== 'submit')
      invalid('Only submit accepts recordingId')
    if (params.preferLabels !== undefined && params.command !== 'stop')
      invalid('Only stop accepts preferLabels')
    if (params.command === 'start') {
      const [device] = parseDevices([params.device])
      checkInteractiveDevices([device])
      if (typeof this.submission === 'object' && this.submission.state === 'sending')
        throw new AutomationFault('BUSY', 'Submission in progress')
      if (this.active || this.busy.has(device)) throw new AutomationFault('BUSY', 'Recording or device busy')
      this.submission = undefined
      this.active = { device, recorder: new Recording() }
    } else if (params.device !== undefined) invalid('Only start accepts a device')
    if (params.command === 'submit') return this.submitRecording(params.recordingId, timeout, signal)
    const active = this.active
    if (params.command === 'status' || params.command === 'start') {
      return active ? { active: true, device: active.device, ...active.recorder.status } : { active: false }
    }
    if (!active) invalid('No active recording')
    if (this.busy.has(active.device)) throw new AutomationFault('BUSY', 'Wait for the active action')
    this.active = undefined
    if (params.command === 'cancel') {
      this.submission = 'cancelled'
      return { active: false, cancelled: true }
    }
    const recording = active.recorder.snapshot(params.preferLabels === true)
    const coordinateTaps = recording.steps.flatMap((step, i) =>
      step.action === 'tap' && 'x' in step ? [i + 1] : [],
    )
    const status = active.recorder.status
    this.submission = status.full
      ? 'truncated'
      : !status.count
      ? 'empty'
      : active.recorder.hasInputEcho
      ? 'input-echo'
      : { id: randomUUID(), expiresAt: Date.now() + 15 * 60 * 1000, state: 'ready' }
    this.last = status.count && !status.full ? structuredClone(recording) : undefined
    return {
      active: false,
      ...status,
      recording,
      ...(typeof this.submission === 'object'
        ? { recordingId: this.submission.id }
        : { submissionUnavailable: this.submission }),
      ...(coordinateTaps.length
        ? {
            coordinateTaps,
            warning: 'Review coordinate taps before replay. Layout changes can cause mistaps.',
          }
        : {}),
    }
  }

  private async reserve<T>(devices: string[], work: () => Promise<T>) {
    if (devices.some((device) => this.busy.has(device)) || devices.length + this.busy.size > maxDevices)
      throw new AutomationFault('BUSY', 'Wait for active phone operations to finish')
    devices.forEach((device) => this.busy.add(device))
    try {
      return await work()
    } finally {
      devices.forEach((device) => this.busy.delete(device))
    }
  }

  async run(name: string, params: Record<string, unknown>, timeout: unknown, signal: AbortSignal) {
    const fresh = !this.connection
    this.connection ??= 'ordinary'
    if (name === 'phone_explore') {
      if (this.connection !== 'exploration' && (!fresh || params.command !== 'pair'))
        throw new AutomationFault('UNAUTHORIZED', 'Pair first on a new connection')
      return this.explore(params, timeout, signal)
    }
    if (this.connection === 'exploration')
      throw new AutomationFault('UNAUTHORIZED', 'This connection can only explore the approved test app')
    if (this.readingAnalysis) throw new AutomationFault('BUSY', 'Wait for the analysis read')
    if (this.analysisOnly && name !== 'phone_analyze_failure')
      throw new AutomationFault('UNAUTHORIZED', 'This connection can only analyze failures')
    if (name === 'phone_record') return this.record(params, timeout, signal)
    if (name === 'phone_review') return this.review(params, timeout, signal)
    if (name === 'phone_analyze_failure') return this.analyzeFailure(params, timeout, signal)
    if (name === 'phone_draft') {
      if (Object.keys(params).some((key) => key !== 'script')) invalid('Only script is accepted')
      return this.deliver(params.script, timeout, signal)
    }
    if (!workflowTools.some((tool) => name === tool)) {
      const deadline = Date.now() + validatePhoneTool(name, params, timeout)
      if (name === 'phone_list') {
        await this.start(deadline, signal)
        return this.discovery.run(name, params, deadline, signal)
      }
      const [device] = parseDevices([params.device])
      checkInteractiveDevices([device])
      return this.reserve([device], async () => {
        await this.start(deadline, signal)
        const recorder = this.active?.device === device ? this.active.recorder : undefined
        return this.controller(device).run(name, params, deadline, signal, recorder)
      })
    }
    const interactive = name === 'phone_parallel'
    const field = interactive ? 'step' : name === 'phone_test' ? 'steps' : 'recording'
    const fields = ['devices', 'image', 'variables', 'parallelism', field]
    if (!interactive) fields.push('requireAssertions', 'linkConfirmed')
    if (name === 'phone_test') fields.push('project')
    if (Object.keys(params).some(key => !fields.includes(key))) invalid('Unknown workflow parameter')
    const script = interactive
      ? { version: 1, steps: [params.step] }
      : name === 'phone_test'
      ? { version: 1, steps: params.steps, ...(Object.hasOwn(params, 'project') && { project: params.project }) }
      : params.recording === undefined
      ? this.last
      : params.recording
    if (script === undefined) invalid('No recording available. Provide a recording or stop one first.')
    const run = parseRun(script, { image: interactive, ...params }, this.policy.allow)
    if (interactive) checkInteractiveDevices(run.devices)
    if (params.linkConfirmed !== undefined && typeof params.linkConfirmed !== 'boolean') invalid()
    if (run.script.steps.some(step => step.action === 'open_link')) {
      if (params.linkConfirmed !== true) throw new AutomationFault('UNAUTHORIZED', 'Confirm app links before running')
      if (run.image) invalid('App link runs do not capture images')
    }
    if (interactive && ('app' in run.script.steps[0] || 'control' in run.script.steps[0]))
      invalid('Use phone_test for project steps')
    const deadline =
      Date.now() +
      validateParameters(
        {
          description: '',
          readOnly: false,
          required: [],
          parameters: {},
          timeoutMs: 120000,
        },
        {},
        timeout,
      )
    if (this.active && run.devices.includes(this.active.device))
      throw new AutomationFault('BUSY', 'Stop recording on this device first')
    return this.reserve(run.devices, async () => {
      await this.start(deadline, signal)
      const context = { deadline, signal: AbortSignal.any([signal, this.shutdown.signal]) }
      if (interactive) return runParallelStep(run, context, (device) => this.controller(device))
      // A script owns a separate lease until its last step. Keep any prior
      // interactive mirror open but retire IDs issued before the run.
      run.devices.forEach((d) => this.phones.get(d)?.forgetScreen())
      return runWorkflow(run, {
        ...context,
        requestFor: () => this.call,
        platforms: this.policy.platforms,
        annotate: this.annotate,
        ids: this.ids,
      })
    })
  }
}
