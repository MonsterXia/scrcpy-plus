// SPDX-License-Identifier: MIT
import type { McpAccess } from './mcp'
import { phonePlatforms, type PhonePlatform } from './phone'
import { AutomationFault, invalid, isRecord, validateParameters } from './protocol'
import type { ErrorCode, Outcome, ParameterSchema } from './protocol'
import { isVariableName, variableBindings } from './workflowVariables'
import { invalidLinkStep, linkVariables, validLinkTemplate } from './workflowLink'
import type { LinkResult } from '../appLinks'
export { isVariableName, variablePattern } from './workflowVariables'
import { parseReproduction, type Reproduction } from './reproduction'
import { androidId, checkProjectKey, parseProject, projectKey, type ProjectIssue, type WorkflowProject } from './workflowProject'

export const maxDevices = 8
export const maxSteps = 100
export const maxParallel = 4
export const defaultWaitMs = 15000
export const directions = ['up', 'down', 'left', 'right'] as const
export const workflowKeys = ['enter', 'backspace', 'tab', ...directions] as const
export type Direction = (typeof directions)[number]
export type WorkflowKey = (typeof workflowKeys)[number]
export type Point = {
  x: number
  y: number
  orientation?: 'portrait' | 'landscape'
}
export type WorkflowStep = { delayMs?: number; platform?: PhonePlatform } & (
  | { action: 'observe' | 'home' | 'back' }
  | { action: 'tap'; label: string; role?: string }
  | { action: 'tap'; resourceId: string }
  | { action: 'tap'; control: string }
  | ({ action: 'tap' } & Point)
  | { action: 'swipe'; direction: Direction }
  | ({ action: 'swipe'; toX: number; toY: number; durationMs: number } & Point)
  | ({ action: 'scroll'; dx: number; dy: number } & Point)
  | { action: 'type'; variable: string }
  | { action: 'key'; key: WorkflowKey }
  | { action: 'open_app' | 'assert_app'; name: string }
  | { action: 'open_app' | 'assert_app'; app: string }
  | { action: 'open_link'; app: string; url: string; marker: string }
  | { action: 'assert_text' | 'assert_not_text'; text: string }
  | { action: 'wait'; text: string; timeoutMs?: number }
  | { action: 'wait_clickable'; control: string; timeoutMs?: number }
  | { action: 'wait_gone'; control: string; timeoutMs?: number }
  | { action: 'wait_gone'; text: string; timeoutMs?: number }
  | { action: 'pause'; ms: number }
)
export interface Workflow {
  version: 1
  project?: WorkflowProject
  reproduction?: Reproduction
  steps: WorkflowStep[]
}
export interface WorkflowRun {
  devices: string[]
  script: Workflow
  variables: Record<string, string>
  variablesByDevice?: ReadonlyMap<string, Record<string, string>>
  parallelism: number
  requireAssertions?: boolean
  image: boolean
}
export type WaitReason = 'missing' | 'ambiguous' | 'hidden' | 'disabled' | 'obscured' | 'unreachable'
  | 'incomplete' | 'read-failed' | 'wrong-app' | 'unmapped' | 'disconnected' | 'empty' | 'present'
export interface StepReport {
  index: number
  action: WorkflowStep['action']
  ok: boolean
  elapsedMs: number
  code?: ErrorCode | 'ASSERTION_FAILED' | 'AMBIGUOUS_TARGET' | 'SCREEN_CHANGED'
  outcome?: Outcome
  message?: string
  waitReason?: WaitReason
  link?: Pick<LinkResult, 'receipt' | 'state'>
}
export interface PlatformSkip {
  index: number
  action: WorkflowStep['action']
  platform: PhonePlatform
  reason: 'platform-mismatch'
}
export interface DeviceReport {
  smoke?: import('./smoke').SmokeEvidence
  device: string
  source?: 'emulator' | 'device'
  passed: boolean
  elapsedMs: number
  steps: StepReport[]
  platform?: PhonePlatform
  platformSkips?: PlatformSkip[]
  noApplicableSteps?: true
  // All unexecuted steps, including platform exclusions and the tail after a failure.
  skipped: number
  cleanupFailed?: boolean
}
export interface WorkflowReport {
  preflight?: ProjectIssue[]
  passed: boolean
  total: number
  succeeded: number
  elapsedMs: number
  results: DeviceReport[]
}

const text: ParameterSchema = { type: 'string', minLength: 1, maxLength: 255 }
const resourceId = { ...text, pattern: androidId.source }
const unit: ParameterSchema = { type: 'number', minimum: 0, maximum: 1 }
const delta: ParameterSchema = { type: 'number', minimum: -1, maximum: 1 }
const point = { x: unit, y: unit }
const orientation: ParameterSchema = {
  type: 'string',
  enum: ['portrait', 'landscape'],
}
const integer = (maximum: number): ParameterSchema => ({
  type: 'integer',
  minimum: 1,
  maximum,
})
const variable: ParameterSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 48,
}
type Fields = Record<string, ParameterSchema>

// Use the same closed set of fields to advertise each step and validate nested
// scripts, including scripts loaded from disk and the last in-memory recording.
function rule(
  action: WorkflowStep['action'],
  access: McpAccess,
  required: Fields = {},
  optional: Fields = {},
) {
  const parameters: Fields = {
    action: { type: 'string', enum: [action] },
    ...required,
    ...optional,
    platform: { type: 'string', enum: phonePlatforms },
    delayMs: { type: 'integer', minimum: 0, maximum: 5000 },
  }
  return {
    action,
    access,
    parameters,
    required: ['action', ...Object.keys(required)],
  }
}
const rules = [
  rule('observe', 'view'),
  rule('wait', 'view', { text }, { timeoutMs: integer(60000) }),
  rule('wait_clickable', 'view', { control: projectKey }, { timeoutMs: integer(60000) }),
  rule('wait_gone', 'view', { control: projectKey }, { timeoutMs: integer(60000) }),
  rule('wait_gone', 'view', { text }, { timeoutMs: integer(60000) }),
  rule('assert_text', 'view', { text }),
  rule('assert_not_text', 'view', { text }),
  rule('assert_app', 'view', { name: text }),
  rule('assert_app', 'view', { app: projectKey }),
  rule('pause', 'view', { ms: integer(30000) }),
  rule('tap', 'input', { label: text }, { role: text }),
  rule('tap', 'input', { resourceId }),
  rule('tap', 'input', { control: projectKey }),
  rule('tap', 'input', point, { orientation }),
  rule('swipe', 'input', { direction: { type: 'string', enum: directions } }),
  rule('swipe', 'input', { ...point, toX: unit, toY: unit, durationMs: integer(10000) }, { orientation }),
  rule('scroll', 'input', { ...point, dx: delta, dy: delta }, { orientation }),
  rule('type', 'input', { variable }),
  rule('key', 'input', { key: { type: 'string', enum: workflowKeys } }),
  rule('back', 'input'),
  rule('home', 'input'),
  rule('open_app', 'launch', { name: text }),
  rule('open_app', 'launch', { app: projectKey }),
  rule('open_link', 'launch', { app: projectKey, url: { ...text, maxLength: 4096 }, marker: { ...text, maxLength: 256 } }),
]

export function stepPermission(action: unknown) {
  const rule = rules.find((item) => item.action === action)
  return rule && { action: rule.action, access: rule.access }
}

export function stepSchema(allow: readonly McpAccess[], project = true) {
  return {
    oneOf: rules
      .filter((r) => allow.includes(r.access) && (project || (!r.parameters.app && !r.parameters.control)))
      .map((r) => ({
        type: 'object',
        properties: r.parameters,
        required: r.required,
        additionalProperties: false,
      })),
  }
}

export function parseStep(value: unknown, allow: readonly McpAccess[]): WorkflowStep {
  if (!isRecord(value)) invalid('Expected an action object')
  const selected = rules.find(
    (r) => r.action === value.action && r.required.every((key) => Object.hasOwn(value, key)),
  )
  if (!selected) invalid('Unknown action or missing step parameters')
  if (!allow.includes(selected.access)) throw new AutomationFault('UNAUTHORIZED', 'Step permission disabled')
  validateParameters({ ...selected, description: '', readOnly: false }, value)
  if (Object.hasOwn(value, 'app')) checkProjectKey(value.app)
  if (value.action === 'open_link' && !validLinkTemplate(value.url as string))
    invalid('Use an app link with only variable placeholders as query values and no fragment')
  if (Object.hasOwn(value, 'control')) checkProjectKey(value.control)
  for (const field of Object.values(value))
    if (typeof field === 'string' && (!field.trim() || field.includes('\0'))) invalid('Invalid step text')
  if (value.action === 'type' && !isVariableName(value.variable))
    invalid('Use a variable name such as input1')
  if (value.action === 'scroll' && value.dx === 0 && value.dy === 0) invalid('Expected a scroll delta')
  if (Object.hasOwn(value, 'resourceId') && !androidId.test(String(value.resourceId)))
    invalid('Use a complete Android resource ID such as com.example.app:id/confirm')
  return { ...value } as WorkflowStep
}
export const desktopAccess = ['view', 'input', 'launch'] as const

export function workflowShape(value: unknown) {
  const errors: ('version' | 'steps' | 'fields' | 'project')[] = []
  const record: Record<string, unknown> = isRecord(value) ? value : {}
  const steps: unknown[] = Array.isArray(record.steps) ? record.steps : []
  if (record.version !== 1) errors.push('version')
  if (!steps.length || steps.length > maxSteps) errors.push('steps')
  if (Object.keys(record).some(k => !['version', 'steps', 'project', 'reproduction'].includes(k))) errors.push('fields')
  let reproduction: Reproduction | undefined
  if (Object.hasOwn(record, 'reproduction')) {
    try {
      reproduction = parseReproduction(record.reproduction, maxSteps)
    } catch (error) {
      if (!(error instanceof AutomationFault)) throw error
      errors.push('fields')
    }
  }
  let project: WorkflowProject | undefined
  if (Object.hasOwn(record, 'project')) {
    try {
      project = parseProject(record.project)
    } catch (error) {
      if (!(error instanceof AutomationFault)) throw error
      errors.push('project')
    }
  }
  return { errors, steps, project, reproduction }
}

export function parseWorkflow(value: unknown, allow: readonly McpAccess[] = desktopAccess): Workflow {
  const { errors, steps, project, reproduction } = workflowShape(value)
  if (errors.includes('project')) invalid('Invalid test project')
  if (errors.length) invalid('Expected a version 1 recording with 1–100 steps')
  const script: Workflow = {
    version: 1,
    ...(reproduction && { reproduction }),
    ...(project && { project }),
    steps: Array.from(steps, (step, index) => {
      try {
        return parseStep(step, allow)
      } catch (e) {
        if (e instanceof AutomationFault)
          throw new AutomationFault(e.code, 'Step ' + (index + 1) + ': ' + e.message)
        throw e
      }
    }),
  }
  const misplaced = invalidLinkStep(script.steps)
  if (misplaced >= 0) invalid('Step ' + (misplaced + 1) + ' must be the first action for its platform')
  if (variableNames(script.steps).length > maxSteps) invalid('Too many workflow variables')
  return script
}
export function variableNames(steps: WorkflowStep[]) {
  return [...new Set(steps.flatMap(s =>
    s.action === 'type' ? [s.variable] : s.action === 'open_link' ? linkVariables(s.url) : []))]
}
export function parseDevices(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > maxDevices ||
    Array.from(value).some(
      (d) => typeof d !== 'string' || !d.trim() || d !== d.trim() || d.length > 1024 || d.includes('\0'),
    ) ||
    new Set(value).size !== value.length
  )
    invalid('Choose 1–8 distinct device keys from phone_list')
  return [...value]
}
export function parseRun(
  script: unknown,
  params: Record<string, unknown>,
  allow: readonly McpAccess[] = desktopAccess,
): WorkflowRun {
  const parsed = parseWorkflow(script, allow)
  const devices = parseDevices(params.devices)
  const { parallelism = maxParallel, image = false, variables = {}, requireAssertions = false } = params
  if (typeof requireAssertions !== 'boolean') invalid('Expected a boolean for requireAssertions')
  const names = variableNames(parsed.steps)
  const bindings = variableBindings(names, devices, variables, params.variableRows)
  if (
    typeof parallelism !== 'number' ||
    !Number.isInteger(parallelism) ||
    parallelism < 1 ||
    parallelism > maxParallel ||
    typeof image !== 'boolean'
  )
    invalid('Invalid parallelism or image flag')
  return {
    script: parsed,
    devices,
    parallelism,
    image,
    ...(requireAssertions && { requireAssertions }),
    ...bindings,
  }
}
