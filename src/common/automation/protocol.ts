// Machine-facing tool descriptions are protocol data, independent of GUI locale.
import descriptions from './descriptions.json'
import type { ActivityClaim } from './activityClaim'
export const API_VERSION = 1 as const
export const MAX_REQUEST_BYTES = 1024 * 1024
export const MAX_IMAGE_BYTES = 32 * 1024 * 1024
export type ErrorCode = 'INVALID_ARGUMENT' | 'VERSION_MISMATCH' | 'UNSUPPORTED' | 'NOT_FOUND' | 'UNAVAILABLE' | 'BUSY' | 'UNAUTHORIZED' | 'TIMEOUT' | 'OUTCOME_UNKNOWN' | 'INTERNAL' | 'CANCELLED'
export type Outcome = 'not-started' | 'completed' | 'unknown'
export interface AutomationError { code: ErrorCode; message: string; retryable: boolean; outcome: Outcome }
export type AutomationResult<T = unknown> =
  | { apiVersion: 1; requestId: string; ok: true; data: T }
  | { apiVersion: 1; requestId: string; ok: false; error: AutomationError }
export type ClientRole = 'persistent' | 'interactive' | 'workflow'
export interface AutomationContext {
  clientId: string
  // Local execution metadata only. The v1 request schema never accepts a role.
  clientRole?: ClientRole
  // Untrusted advisory metadata from the adapter, never used for authorization.
  activityClaim?: ActivityClaim
  // Main process only, called after validating a supplied positional input frame.
  reportActivityFrame?: () => void
  // The HTTP boundary resolves cancellation and encoding after the handler returns.
  onServiceReceipt?: (record: (result: AutomationResult) => void) => void
  deadline: number
  signal: AbortSignal
  // The HTTP deadline can elapse while the snapshot's Windows wrapper is still being stopped.
  reportSnapshotTransfer?: (active: boolean) => void
  // Internal to the main process. The authenticated workflow lease supplies
  // this check after queueing, never the caller's request parameters.
  checkWorkflowTarget?: (targets?: unknown) => void
}
export class AutomationFault extends Error {
  constructor(public code: ErrorCode, message: string, public outcome: Outcome = 'not-started', public retryable = false) { super(message) }
}
export class FrameGenerationChanged extends AutomationFault {
  constructor() { super('UNAVAILABLE', 'Mirror reset') }
}
export class UnconfirmedProcessCleanup extends AutomationFault {
  constructor(message: string) { super('OUTCOME_UNKNOWN', message, 'unknown') }
}
export function snapshotOutcomeUnknown() {
  return new AutomationFault('OUTCOME_UNKNOWN', 'Snapshot transfer outcome could not be confirmed', 'unknown')
}
export interface ParameterSchema {
  type: 'string' | 'integer' | 'number' | 'boolean'
  minLength?: number; maxLength?: number; minimum?: number; maximum?: number; enum?: readonly string[]
}
export interface OperationSchema {
  description: string
  readOnly: boolean
  timeoutMs?: number
  parameters: Record<string, ParameterSchema>
  required: readonly string[]
}
const identity: ParameterSchema = { type: 'string', minLength: 1, maxLength: 256 }
const androidUserId: ParameterSchema = { type: 'integer', minimum: 0, maximum: 2147483647 }
const position: ParameterSchema = { type: 'number', minimum: 0, maximum: 16384 }
const session = { session: identity }
const pointer = { ...session, frame: identity, x: position, y: position }
const portDirection: ParameterSchema = { type: 'string', enum: ['forward','reverse'] }
export const operations: Record<string, OperationSchema> = {
  'service.status': { description: descriptions['service.status'], readOnly: true, parameters: {}, required: [] },
  'doctor': { description: descriptions['doctor'], readOnly: true, parameters: {}, required: [] },
  'schema': { description: descriptions['schema'], readOnly: true, parameters: {}, required: [] },
  'devices.list': { description: descriptions['devices.list'], readOnly: false, parameters: {}, required: [] },
  'devices.capabilities': { description: descriptions['devices.capabilities'], readOnly: false, parameters: { device: { type: 'string', minLength: 1, maxLength: 1024 } }, required: ['device'] },
  'sessions.start': { description: descriptions['sessions.start'], readOnly: false, parameters: { device: { type: 'string', minLength: 1, maxLength: 1024 } }, required: ['device'] },
  'sessions.list': { description: descriptions['sessions.list'], readOnly: true, parameters: {}, required: [] },
  'sessions.get': { description: descriptions['sessions.get'], readOnly: true, parameters: session, required: ['session'] },
  'sessions.wait': { description: descriptions['sessions.wait'], readOnly: true, timeoutMs: 60000, parameters: { ...session, state: { type: 'string', enum: ['starting','authorizing','waiting','running','disconnected','error','stopping','stopped'] } }, required: ['session'] },
  'sessions.leases': { description: descriptions['sessions.leases'], readOnly: true, parameters: {}, required: [] },
  'sessions.release': { description: descriptions['sessions.release'], readOnly: false, parameters: { lease: identity }, required: ['lease'] },
  'sessions.stop': { description: descriptions['sessions.stop'], readOnly: false, parameters: { ...session, lease: identity }, required: ['session','lease'] },
  'screen.capture': { description: descriptions['screen.capture'], readOnly: true, parameters: { ...session, maxAgeMs: { type: 'integer', minimum: 0, maximum: 600000 }, allowStale: { type: 'boolean' }, afterAction: identity }, required: ['session'] },
  'input.tap': { description: descriptions['input.tap'], readOnly: false, parameters: pointer, required: ['session','frame','x','y'] },
  'input.swipe': { description: descriptions['input.swipe'], readOnly: false, parameters: { ...pointer, toX: position, toY: position, durationMs: { type: 'integer', minimum: 1, maximum: 10000 } }, required: ['session','frame','x','y','toX','toY','durationMs'] },
  'input.scroll': { description: descriptions['input.scroll'], readOnly: false, parameters: { ...pointer, dx: { type: 'number', minimum: -1, maximum: 1 }, dy: { type: 'number', minimum: -1, maximum: 1 } }, required: ['session','frame','x','y','dx','dy'] },
  'input.text': { description: descriptions['input.text'], readOnly: false, parameters: { ...session, text: { type: 'string', maxLength: 16384 } }, required: ['session','text'] },
  'input.key': { description: descriptions['input.key'], readOnly: false, parameters: { ...session, key: { type: 'string', enum: ['home','back','enter','backspace','tab','up','down','left','right','power','volume-up','volume-down'] } }, required: ['session','key'] },
  'mirrors.capture': { description: descriptions['mirrors.capture'], readOnly: true, parameters: {}, required: [] },
  'mirrors.layout': { description: descriptions['mirrors.layout'], readOnly: true, parameters: {}, required: [] },
  'mirrors.arrange': { description: descriptions['mirrors.arrange'], readOnly: false, parameters: { layout: { type: 'string', enum: ['independent', 'side-by-side', 'merged'] } }, required: ['layout'] },
  'mirrors.focus': { description: descriptions['mirrors.focus'], readOnly: false, parameters: { device: identity }, required: ['device'] },
  'screen.snapshot': { description: descriptions['screen.snapshot'], readOnly: true, parameters: { device: identity }, required: ['device'] },
  'webviews.list': { description: descriptions['webviews.list'], readOnly: true, parameters: { device: identity }, required: ['device'] },
  'webviews.dom': { description: descriptions['webviews.dom'], readOnly: true, parameters: { device: identity, targetId: identity }, required: ['device','targetId'] },
  'files.list': { description: descriptions['files.list'], readOnly: true, parameters: { device: identity, path: { type: 'string', minLength: 1, maxLength: 4096 }, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device'] },
  'processes.stop': { description: descriptions['processes.stop'], readOnly: false, parameters: { device: identity, pid: { type: 'integer', minimum: 2, maximum: 2147483647 }, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle','pid'] },
  'overview.get': { description: descriptions['overview.get'], readOnly: true, parameters: { device: identity }, required: ['device'] },
  'apps.list': { description: descriptions['apps.list'], readOnly: true, parameters: { device: identity, androidUserId, userOnly: { type: 'boolean' }, withAndroidUser: { type: 'boolean' }, matchLabel: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device'] },
  'apps.info': { description: descriptions['apps.info'], readOnly: true, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.top': { description: descriptions['apps.top'], readOnly: true, parameters: { device: identity }, required: ['device'] },
  'processes.list': { description: descriptions['processes.list'], readOnly: true, parameters: { device: identity }, required: ['device'] },
  'apps.start': { description: descriptions['apps.start'], readOnly: false, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 }, ability: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.stop': { description: descriptions['apps.stop'], readOnly: false, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.uninstall': { description: descriptions['apps.uninstall'], readOnly: false, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.clear-data': { description: descriptions['apps.clear-data'], readOnly: false, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.clear-cache': { description: descriptions['apps.clear-cache'], readOnly: false, parameters: { device: identity, androidUserId, bundle: { type: 'string', minLength: 1, maxLength: 255 } }, required: ['device','bundle'] },
  'apps.install': { description: descriptions['apps.install'], readOnly: false, timeoutMs: 120000, parameters: { device: identity, androidUserId, path: { type: 'string', minLength: 1, maxLength: 4096 } }, required: ['device','path'] },
  'logs.capture': { description: descriptions['logs.capture'], readOnly: true, timeoutMs: 70000, parameters: { device: identity, durationMs: { type: 'integer', minimum: 1, maximum: 60000 }, maxBytes: { type: 'integer', minimum: 1, maximum: 1048576 } }, required: ['device'] },
  'layout.dump': { description: descriptions['layout.dump'], readOnly: true, parameters: { device: identity, withDisplay: { type: 'boolean' } }, required: ['device'] },
  'shell.run': { description: descriptions['shell.run'], readOnly: false, parameters: { device: identity, command: { type: 'string', minLength: 1, maxLength: 65536 }, maxBytes: { type: 'integer', minimum: 1, maximum: 131072 } }, required: ['device','command'] },
  'ports.list': { description: descriptions['ports.list'], readOnly: true, parameters: { device: identity, direction: portDirection }, required: ['device','direction'] },
  'ports.add': { description: descriptions['ports.add'], readOnly: false, parameters: { device: identity, direction: portDirection, local: identity, remote: identity }, required: ['device','direction','local','remote'] },
  'ports.remove': { description: descriptions['ports.remove'], readOnly: false, parameters: { device: identity, direction: portDirection, local: identity, remote: identity }, required: ['device','direction','local','remote'] },
}
// Adapter-only requests share the authenticated transport. Keep them out of
// the public operation list used by the CLI and full-mode MCP clients.
export const transportOperations: Record<string, OperationSchema> = {
  ...operations,
  'sessions.start': { ...operations['sessions.start'], parameters: { device: identity, existingOnly: { type: 'boolean' } } },
  'apps.link-check': {
    description: descriptions['apps.link-check'],
    readOnly: true,
    parameters: { device: identity, platform: { type: 'string', enum: ['android', 'harmony', 'ios'] },
      bundle: operations['apps.start'].parameters.bundle, web: { type: 'boolean' } },
    required: ['device', 'platform', 'bundle', 'web'],
  },
  'apps.link': {
    description: descriptions['apps.link'],
    readOnly: false,
    parameters: { device: identity, platform: { type: 'string', enum: ['android', 'harmony', 'ios'] },
      bundle: operations['apps.start'].parameters.bundle, androidUserId: { type: 'string', minLength: 1, maxLength: 10 },
      connectionGeneration: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
      url: { type: 'string', minLength: 1, maxLength: 4096 }, marker: { type: 'string', minLength: 1, maxLength: 256 } },
    required: ['device', 'platform', 'bundle', 'connectionGeneration', 'url', 'marker'],
  },
  'workflow.explore': {
    description: descriptions.phone_explore,
    readOnly: false,
    parameters: {
      command: { type: 'string', enum: ['pair', 'status', 'step', 'stop'] },
      platforms: { type: 'string', minLength: 1, maxLength: 64 },
      nonce: { type: 'string', minLength: 36, maxLength: 36 },
      ticket: { type: 'string', minLength: 36, maxLength: 36 },
      action: { type: 'string', minLength: 1, maxLength: 64 },
    },
    required: ['command', 'platforms', 'nonce'],
  },
  'workflow.draft': {
    description: descriptions.phone_draft,
    readOnly: false,
    parameters: {
      script: { type: 'string', minLength: 1, maxLength: 65536 },
      source: { type: 'string', enum: ['recording'] },
      input: { type: 'boolean' },
      launch: { type: 'boolean' },
    },
    required: ['script', 'input', 'launch'],
  },
  'workflow.review': {
    description: descriptions.phone_review,
    readOnly: false,
    parameters: {
      command: { type: 'string', enum: ['pair', 'read', 'submit'] },
      platforms: { type: 'string', minLength: 1, maxLength: 64 },
      nonce: { type: 'string', minLength: 36, maxLength: 36 },
      frame: { type: 'integer', minimum: 1, maximum: 3 },
      reviewId: { type: 'string', minLength: 36, maxLength: 36 },
      findings: { type: 'string', minLength: 1, maxLength: 32768 },
    },
    required: ['command', 'platforms', 'nonce'],
  },
  'workflow.analysis': {
    description: descriptions.phone_analyze_failure,
    readOnly: false,
    parameters: {
      command: { type: 'string', enum: ['pair', 'read', 'submit'] },
      platforms: { type: 'string', minLength: 1, maxLength: 64 },
      nonce: { type: 'string', minLength: 36, maxLength: 36 },
      analysisId: { type: 'string', minLength: 36, maxLength: 36 },
      analysis: { type: 'string', minLength: 1, maxLength: 16384 },
    },
    required: ['command', 'platforms', 'nonce'],
  },
}
export interface AutomationRequest {
  apiVersion: 1; requestId: string; clientId: string; operation: string
  params: Record<string, unknown>; timeoutMs: number
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
export function invalid(message = 'Invalid request'): never { throw new AutomationFault('INVALID_ARGUMENT', message) }
export function parseRequest(value: unknown): AutomationRequest {
  if (!isRecord(value)) invalid()
  if (value.apiVersion !== API_VERSION) throw new AutomationFault('VERSION_MISMATCH', 'Protocol version must be 1')
  const allowed = ['apiVersion', 'requestId', 'clientId', 'operation', 'params', 'timeoutMs']
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('Unknown request field')
  for (const field of ['requestId', 'clientId']) {
    if (typeof value[field] !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(value[field] as string)) invalid(`Invalid ${field}`)
  }
  if (typeof value.operation !== 'string' || !Object.hasOwn(transportOperations, value.operation)) invalid('Unknown operation')
  const definition = transportOperations[value.operation]
  const timeoutMs = validateParameters(definition, value.params, value.timeoutMs)
  return { apiVersion: 1, requestId: value.requestId as string, clientId: value.clientId as string, operation: value.operation as string, params: value.params as Record<string, unknown>, timeoutMs }
}
export function validateParameters(definition: OperationSchema, params: unknown, timeout?: unknown) {
  if (!isRecord(params)) invalid('Parameters must be an object')
  for (const key of definition.required) if (!Object.hasOwn(params, key)) invalid(`Missing parameter: ${key}`)
  for (const [key, item] of Object.entries(params)) {
    if (!Object.hasOwn(definition.parameters, key)) invalid(`Unknown parameter: ${key}`)
    const rule = definition.parameters[key]
    if (rule.type === 'string') {
      if (typeof item !== 'string' || item.length < (rule.minLength ?? 0) || item.length > (rule.maxLength ?? 16384) || (rule.enum && !rule.enum.includes(item))) invalid(`Invalid parameter: ${key}`)
    } else if (rule.type === 'boolean') {
      if (typeof item !== 'boolean') invalid(`Invalid parameter: ${key}`)
    } else if (typeof item !== 'number' || !Number.isFinite(item) || (rule.type === 'integer' && !Number.isInteger(item)) || item < (rule.minimum ?? -Infinity) || item > (rule.maximum ?? Infinity)) invalid(`Invalid parameter: ${key}`)
  }
  const timeoutMs = timeout === undefined ? definition.timeoutMs ?? 30000 : timeout
  if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) invalid('timeoutMs must be an integer from 1 to 600000')
  return timeoutMs
}
export function success<T>(requestId: string, data: T): AutomationResult<T> { return { apiVersion: 1, requestId, ok: true, data } }
export function failure(requestId: string, error: unknown): AutomationResult<never> {
  const fault = error instanceof AutomationFault ? error : new AutomationFault('INTERNAL', 'Operation failed')
  return { apiVersion: 1, requestId, ok: false, error: { code: fault.code, message: fault.message, outcome: fault.outcome, retryable: fault.retryable } }
}
export function exitCode(result: AutomationResult): number {
  if (result.ok) return 0
  const codes: Record<ErrorCode, number> = { INVALID_ARGUMENT: 2, VERSION_MISMATCH: 2, UNSUPPORTED: 3, NOT_FOUND: 4, UNAVAILABLE: 4, BUSY: 4, UNAUTHORIZED: 5, TIMEOUT: 6, OUTCOME_UNKNOWN: 7, INTERNAL: 7, CANCELLED: 130 }
  return codes[result.error.code] ?? 7
}
export function publicSchema() {
  return { apiVersion: API_VERSION, operations: Object.fromEntries(Object.entries(operations).map(([name, op]) => [name, {
    description: op.description, readOnly: op.readOnly, timeoutMs: op.timeoutMs ?? 30000,
    inputSchema: { type: 'object', properties: op.parameters, required: op.required, additionalProperties: false },
  }])) }
}
export function checkContext(context: AutomationContext) {
  if (context.signal.aborted) throw context.signal.reason instanceof AutomationFault ? context.signal.reason : new AutomationFault('CANCELLED', 'Operation cancelled')
  if (Date.now() >= context.deadline) throw new AutomationFault('TIMEOUT', 'Operation deadline exceeded', 'not-started', true)
}
