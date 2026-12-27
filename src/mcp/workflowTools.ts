// SPDX-License-Identifier: MIT
import descriptions from '../common/automation/descriptions.json'
import { workflowTools, type McpPolicy } from '../common/automation/mcp'
import { AutomationFault, invalid, transportOperations, validateParameters } from '../common/automation/protocol'
import { Recording } from '../common/automation/recording'
import { projectSchema } from '../common/automation/workflowProject'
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
    command: { type: 'string', enum: ['start', 'status', 'stop', 'cancel'] },
    device: { type: 'string', minLength: 1, maxLength: 1024 },
    preferLabels: { type: 'boolean' },
  },
  required: ['command'],
} as const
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
  const recording = {
    type: 'object',
    required: ['version', 'steps'],
    additionalProperties: false,
    properties: { version: { type: 'integer', enum: [1] }, steps, project: projectSchema },
  }
  return {
    ...Object.fromEntries(
      Object.entries(phoneTools).map(([name, def]) => [
        name,
        name === 'phone_list' ? def : { ...def, required: ['device', ...def.required] },
      ]),
    ),
    phone_record: recordTool,
    phone_draft: {
      description: descriptions.phone_draft,
      readOnly: false,
      parameters: { script: recording },
      required: ['script'],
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
      parameters: { ...batch, steps, project: projectSchema },
      required: ['devices', 'steps'],
    },
    phone_replay: {
      description: descriptions.phone_replay,
      readOnly: false,
      parameters: { ...batch, recording },
      required: ['devices'],
    },
  }
}

type Start = (deadline: number, signal: AbortSignal) => Promise<void>
export class PhoneAutomation {
  private readonly draftIdentity = createPhoneIdentity('workflow')
  private readonly ids = { next: 1 }
  private readonly phones = new Map<string, PhoneController>()
  private readonly busy = new Set<string>()
  private readonly discovery: PhoneController
  private active?: { device: string; recorder: Recording }
  private last?: Workflow
  private readonly shutdown = new AbortController()

  constructor(
    private call: PhoneRequest,
    private policy: McpPolicy,
    private annotate: typeof annotateFrame,
    private start: Start,
  ) {
    this.discovery = new PhoneController(call, policy.platforms)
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
    this.shutdown.abort()
    this.active = this.last = undefined
    this.discovery.close()
    for (const device of this.phones.keys()) this.discard(device)
  }

  private record(params: Record<string, unknown>, timeout: unknown) {
    validateParameters(recordTool, params, timeout)
    if (params.preferLabels !== undefined && params.command !== 'stop')
      invalid('Only stop accepts preferLabels')
    if (params.command === 'start') {
      const [device] = parseDevices([params.device])
      if (this.active || this.busy.has(device)) throw new AutomationFault('BUSY', 'Recording or device busy')
      this.active = { device, recorder: new Recording() }
    } else if (params.device !== undefined) invalid('Only start accepts a device')
    const active = this.active
    if (params.command === 'status' || params.command === 'start') {
      return active ? { active: true, device: active.device, ...active.recorder.status } : { active: false }
    }
    if (!active) invalid('No active recording')
    if (this.busy.has(active.device)) throw new AutomationFault('BUSY', 'Wait for the active action')
    this.active = undefined
    if (params.command === 'cancel') return { active: false, cancelled: true }
    const recording = active.recorder.snapshot(params.preferLabels === true)
    const coordinateTaps = recording.steps.flatMap((step, i) =>
      step.action === 'tap' && 'x' in step ? [i + 1] : [],
    )
    this.last = recording.steps.length && !active.recorder.status.full ? recording : undefined
    return {
      active: false,
      ...active.recorder.status,
      recording,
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
    if (name === 'phone_record') return this.record(params, timeout)
    if (name === 'phone_draft') {
      if (Object.keys(params).some((key) => key !== 'script')) invalid('Only script is accepted')
      const { allow } = this.policy
      const draft = {
        script: JSON.stringify(parseDraft(params.script, allow)),
        input: allow.includes('input'),
        launch: allow.includes('launch'),
      }
      const duration = validateParameters(transportOperations['workflow.draft'], draft, timeout)
      // Never start the desktop or acquire a device lease to deliver a draft.
      return this.call('workflow.draft', draft, {
        ...this.draftIdentity,
        deadline: Date.now() + duration,
        signal: AbortSignal.any([signal, this.shutdown.signal]),
      })
    }
    if (!workflowTools.some((tool) => name === tool)) {
      const deadline = Date.now() + validatePhoneTool(name, params, timeout)
      if (name === 'phone_list') {
        await this.start(deadline, signal)
        return this.discovery.run(name, params, deadline, signal)
      }
      const [device] = parseDevices([params.device])
      return this.reserve([device], async () => {
        await this.start(deadline, signal)
        const recorder = this.active?.device === device ? this.active.recorder : undefined
        return this.controller(device).run(name, params, deadline, signal, recorder)
      })
    }
    const interactive = name === 'phone_parallel'
    const field = interactive ? 'step' : name === 'phone_test' ? 'steps' : 'recording'
    if (
      Object.keys(params).some(
        (key) => !['devices', 'image', 'variables', 'parallelism', field].includes(key) &&
          !(name === 'phone_test' && key === 'project'),
      )
    )
      invalid('Unknown workflow parameter')
    const script = interactive
      ? { version: 1, steps: [params.step] }
      : name === 'phone_test'
      ? { version: 1, steps: params.steps, ...(Object.hasOwn(params, 'project') && { project: params.project }) }
      : params.recording === undefined
      ? this.last
      : params.recording
    if (script === undefined) invalid('No recording available. Provide a recording or stop one first.')
    const run = parseRun(script, { image: interactive, ...params }, this.policy.allow)
    if (interactive && 'app' in run.script.steps[0]) invalid('Use phone_test for project steps')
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
