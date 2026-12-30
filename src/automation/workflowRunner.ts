// SPDX-License-Identifier: MIT
import { AutomationFault, checkContext, FrameGenerationChanged, isRecord, MAX_IMAGE_BYTES } from '../common/automation/protocol'
import type { DeviceReport, StepReport, WorkflowReport, WorkflowRun } from '../common/automation/workflow'
import { workflowEmulatorSerial } from '../common/automation/workflowEmulator'
import type { DeviceTiming, FailureImage, MissingImage, ReadCheckpoint, StepTiming, WorkflowCheckpoint } from '../common/automation/desktopWorkflow'
import { appliesTo, phonePlatforms, type PhonePlatform } from '../common/automation/phone'
import { PhoneController, type PhonePresentation, type StepObserver } from './phone'
import type { PhoneRequest, WorkflowTarget } from './phoneSession'
import { MissingTapTarget, StepFailure } from './phoneSteps'
import { WaitFailure } from './phoneWait'
import { createPhoneIdentity } from './clientIdentity'
import { preflightProject } from './projectPreflight'
import { checkpointBudget } from './checkpointControls'

interface RunContext {
  deadline: number
  signal: AbortSignal
}
interface BatchOptions extends RunContext {
  pages?: {
    device: string
    sample(index: number, phase: 'before' | 'after', ...args: Parameters<StepObserver>): Promise<void>
  }
  timings?: Map<string, DeviceTiming>
  missingTargets?: Set<number>
  failureImages?: FailureImage[]
  missingImages?: Record<number, MissingImage>
  onFailure?: (deviceIndex: number, start: number, end: number) => void
  timeline?: {
    start(device: string): void
    step(device: string, index: number, start: number, end: number, state: 'ok' | 'failed' | 'cancelled'): void
    stop(device: string): void
  }
  checkpoints?: {
    groups: ReadonlyMap<number, WorkflowCheckpoint>
    read: ReadCheckpoint
    selected?: (device: string, step: number) => boolean
  }
  progress?: (deviceIndex: number, completed: number) => void
}
interface ScriptOptions extends BatchOptions, PhonePresentation {
  requestFor: (device: string) => PhoneRequest
  platforms?: readonly PhonePlatform[]
}
interface Result extends DeviceReport {
  screen?: Record<string, unknown>
}

// Describe the requested selection even if a temporary key expires in the
// queue or preflight blocks the batch. Only service discovery authorizes it.
export function workflowSource(devices: string[], device: string): Pick<DeviceReport, 'source'> {
  if (!devices.some(workflowEmulatorSerial)) return {}
  return { source: workflowEmulatorSerial(device) ? 'emulator' : 'device' }
}

function failedStep(error: unknown): Pick<StepReport, 'code' | 'message' | 'outcome' | 'waitReason'> {
  if (error instanceof WaitFailure)
    return { code: error.code, waitReason: error.waitReason, message: error.message, outcome: 'not-started' }
  if (error instanceof StepFailure)
    return { code: error.code, message: error.message, outcome: 'not-started' }
  if (error instanceof AutomationFault) {
    // Service errors can contain device data or a submitted value. Only return
    // the machine-readable reason and a local recovery message.
    const { code, outcome } = error
    const message =
      outcome === 'unknown' || outcome === 'completed'
        ? 'Check the phone. Do not repeat this action automatically.'
        : 'Step failed. Check the device and the requested action.'
    return { code, outcome, message }
  }
  const message = 'Check the phone before continuing.'
  return { code: 'INTERNAL', outcome: 'unknown', message }
}

// Each device owns one temporary client and lease from the first step
// through diagnostics and cleanup. Nothing from a previous run is reused.
export async function runWorkflow(run: WorkflowRun, options: ScriptOptions): Promise<WorkflowReport> {
  const { requestFor, platforms = phonePlatforms, annotate, ids } = options
  let targets: Map<string, WorkflowTarget> | undefined
  if (run.requireAssertions || run.script.steps.some(step => 'app' in step || 'control' in step)) {
    const start = Date.now()
    const plan = await preflightProject(run, platforms, requestFor(run.devices[0]), {
      ...createPhoneIdentity('workflow'), signal: options.signal, deadline: options.deadline,
    })
    if (plan.issues.length) return {
      preflight: plan.issues,
      passed: false, total: run.devices.length, succeeded: 0, elapsedMs: Date.now() - start,
      results: run.devices.map(device => ({
        device, ...workflowSource(run.devices, device), passed: false, elapsedMs: 0, steps: [], skipped: run.script.steps.length,
      })),
    }
    targets = plan.targets
  }
  return executeBatch(run, options, (device) =>
    new PhoneController(requestFor(device), platforms, { role: 'workflow', annotate, ids }),
    false, targets,
  )
}

// A parallel interactive action borrows the connection's controllers. Its
// observations and leases remain usable by subsequent manual phone tools.
export function runParallelStep(
  run: WorkflowRun,
  context: RunContext,
  interactive: (device: string) => PhoneController,
) {
  return executeBatch(run, context, interactive, true)
}

async function executeBatch(
  run: WorkflowRun,
  options: BatchOptions,
  controller: (device: string) => PhoneController,
  interactive = false,
  targets?: ReadonlyMap<string, WorkflowTarget>,
): Promise<WorkflowReport> {
  const started = Date.now()
  const {
    devices,
    script: { steps },
    parallelism,
  } = run
  const { deadline, signal, checkpoints, timeline } = options
  const scoped = steps.some(step => step.platform)
  // A text-only absence check has no project preflight. Pin its original
  // attachment too, including when phone_parallel borrows an existing lease.
  const pinTarget = scoped || steps.some(step => step.action === 'wait_gone')
  const results: Result[] = new Array(devices.length)
  let next = 0
  let bytesLeft = MAX_IMAGE_BYTES
  function reserveImage(bytes: Uint8Array, limit = MAX_IMAGE_BYTES) {
    if (bytes.byteLength === 0 || bytes.byteLength > Math.min(limit, bytesLeft)) return false
    bytesLeft -= bytes.byteLength
    return true
  }

  function attachScreen(result: Result, screen: Record<string, unknown>) {
    if (screen.bytes instanceof Uint8Array && !reserveImage(screen.bytes)) {
      delete screen.bytes
      screen.imageOmitted = true
    }
    result.screen = screen
  }

  function captureFailure(error: unknown) {
    const code = error instanceof AutomationFault ? error.code : undefined
    if (signal.aborted || code === 'CANCELLED') return 'cancelled'
    if (code === 'TIMEOUT') return 'timeout'
    if (code === 'NOT_FOUND') return 'disconnected'
    return 'unavailable'
  }

  // Wait only on the device that just completed this step. Never retry a
  // user action or let image collection change the step's verdict.
  async function capture(phone: PhoneController, row: WorkflowCheckpoint['frames'][number], read: ReadCheckpoint) {
    if (!bytesLeft) {
      row.shot = { status: 'unavailable', reason: 'limit' }
      return
    }
    try {
      const controls = run.script.project?.controls
      const until = Math.min(deadline, Date.now() + checkpointBudget(controls))
      const { metadata, png, platform, anchors } = await phone.checkpoint(row.device, until, signal, read, controls)
      if (!reserveImage(png)) {
        row.shot = png.byteLength ? { status: 'unavailable', reason: 'limit' } : { status: 'unavailable' }
        return
      }
      row.platform = platform
      if (anchors) row.anchors = anchors
      row.shot = { status: 'captured', metadata, png: Uint8Array.from(png) }
    } catch (error) {
      row.shot = !signal.aborted && error instanceof FrameGenerationChanged
        ? { status: 'unavailable', reason: 'generation' } : { status: captureFailure(error) }
    }
  }

  async function execute(index: number): Promise<Result> {
    const device = devices[index]
    const variables = run.variablesByDevice ? run.variablesByDevice.get(device)! : run.variables
    const start = Date.now()
    const timing: DeviceTiming | undefined = options.timings && {
      queued: started, start, steps: [], ...(signal.aborted && { cancelledInQueue: true }),
    }
    if (timing) options.timings?.set(device, timing)
    const result: Result = {
      device,
      ...workflowSource(devices, device),
      passed: false,
      elapsedMs: 0,
      steps: [],
      skipped: steps.length,
    }
    let phone: PhoneController | undefined
    let target = targets?.get(device)
    let last = steps.length - 1
    try {
      options.progress?.(index, 0)
      for (const [i, step] of steps.entries()) {
        const since = Date.now()
        const entry: StepReport = {
          index: i + 1,
          action: step.action,
          elapsedMs: 0,
          ok: false,
        }
        // An environment may bind this step on one platform only.
        const frame = checkpoints?.selected && !checkpoints.selected(device, entry.index)
          ? undefined : checkpoints?.groups.get(entry.index)?.frames[index]
        const phases: Partial<Pick<StepTiming, 'delayStart' | 'delayEnd' | 'actionStart'>> = {}
        try {
          if (!phone) {
            checkContext({ clientId: '', deadline, signal })
            phone = controller(device)
            // Keep the initial attachment through acquisition. An excluded device takes no lease.
            if (pinTarget || result.source === 'emulator' || options.pages?.device === device) {
              target ??= await phone.workflowTarget(device, deadline, signal)
              result.platform = target.platform
              while (last >= 0 && !appliesTo(steps[last], result.platform)) last--
            }
          }
          if (step.platform && !appliesTo(step, result.platform)) {
            result.platformSkips ??= []
            result.platformSkips.push({ index: entry.index, action: step.action, platform: step.platform, reason: 'platform-mismatch' })
            if (frame) frame.shot = { status: 'platform' }
            if (timing) {
              const at = Date.now()
              timing.steps.push({ index: entry.index, start: at, end: at })
            }
            options.progress?.(index, entry.index)
            continue
          }
          checkContext({ clientId: '', deadline, signal })
          if (!result.steps.length) timeline?.start(device)
          const image = run.image && i === last
          const screen: Record<string, unknown> | undefined = await phone.step(step, {
            linkResult: link => { entry.link = link },
            before: options.pages?.device === device
              ? (...args) => options.pages!.sample(entry.index, 'before', ...args) : undefined,
            mark: timing ? phase => { phases[phase] = Date.now() } : undefined,
            target,
            project: run.script.project,
            device,
            variables,
            image,
            deadline,
            signal,
            pinned: result.steps.length > 0,
            returnScreen: interactive || image,
          })
          if (isRecord(screen) && screen.observed === false)
            throw new AutomationFault('UNAVAILABLE', 'Screen after action unavailable', 'completed')
          if ((interactive || image) && isRecord(screen)) attachScreen(result, screen)
          entry.ok = true
          const end = Date.now()
          timing?.steps.push({ index: entry.index, start: since, ...phases, end })
          timeline?.step(device, entry.index, since, end, 'ok')
        } catch (error) {
          // Exclude optional diagnostics and session teardown from the step window.
          const end = Date.now()
          timing?.steps.push({ index: entry.index, start: since, ...phases, end })
          options.onFailure?.(index, since, end)
          if (error instanceof MissingTapTarget) options.missingTargets?.add(index)
          Object.assign(entry, failedStep(error))
          if (entry.link?.receipt === 'accepted') entry.outcome = 'completed'
          if (step.action === 'open_link' && !entry.link)
            entry.link = { receipt: 'unsent', state: entry.code === 'CANCELLED' ? 'cancelled' : 'unavailable' }
          timeline?.step(device, entry.index, since, end, entry.code === 'CANCELLED' ? 'cancelled' : 'failed')
          timeline?.stop(device)
          // A failed assertion is read-only. Keep its original result even if
          // the optional diagnostic screenshot cannot be captured.
          if (phone && entry.code === 'ASSERTION_FAILED' && !signal.aborted) {
            const until = Math.min(deadline, Date.now() + 6000)
            if (options.failureImages) {
              let missing: MissingImage | undefined
              try {
                const bytes = bytesLeft > 0 ? await phone.failureImage(device, until, signal) : undefined
                if (bytes && reserveImage(bytes, 8 * 1024 * 1024)) {
                  options.failureImages.push({ device, index: entry.index, png: Uint8Array.from(bytes) })
                } else missing = bytes?.byteLength === 0 ? 'unavailable' : 'limit'
              } catch (error) {
                missing = error instanceof AutomationFault && error.code === 'UNAVAILABLE'
                  ? 'sessionUnavailable' : captureFailure(error)
              }
              if (missing && options.missingImages) options.missingImages[index] = missing
            } else if (run.image) {
              const screen = await phone.evidence(device, until, signal).catch(() => undefined)
              if (screen) attachScreen(result, screen)
            }
          }
        }
        if (i === last && entry.ok) timeline?.stop(device)
        const completedAt = Date.now()
        if (checkpoints && (entry.code === 'CANCELLED' || (entry.ok && signal.aborted))) {
          // Preserve earlier shots, including the outcome of any completed failure diagnostics.
          for (const [step, group] of checkpoints.groups) {
            if (step >= entry.index) group.frames[index].shot = { status: 'cancelled' }
          }
        } else if (frame && checkpoints) {
          if (entry.ok && phone) await capture(phone, frame, checkpoints.read)
          else frame.shot = { status: 'failed' }
        }
        entry.elapsedMs = Date.now() - since
        result.steps.push(entry)
        result.skipped--
        options.progress?.(index, entry.index)
        if (!entry.ok) return result
        const pages = options.pages
        // A slow optional checkpoint cannot establish an immediate destination.
        if (pages?.device === device && phone && !signal.aborted && Date.now() - completedAt <= 1200)
          await phone.afterStep(device, Math.min(deadline, Date.now() + 5000), signal,
            async (...args) => {
              if (Date.now() - completedAt <= 1200) await pages.sample(entry.index, 'after', ...args)
            }).catch(() => undefined)
      }
      if (result.steps.length) result.passed = true
      else result.noApplicableSteps = true
      return result
    } finally {
      timeline?.stop(device)
      if (phone && !interactive) {
        try {
          await phone.release()
        } catch {
          result.cleanupFailed = true
          result.passed = false
        }
      }
      const end = Date.now()
      if (timing) timing.end = end
      result.elapsedMs = end - start
    }
  }
  async function worker() {
    while (next < devices.length) {
      const i = next++
      results[i] = await execute(i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallelism, devices.length) }, worker))
  const succeeded = results.filter((r) => r.passed).length
  return {
    passed: succeeded === devices.length,
    total: devices.length,
    succeeded,
    elapsedMs: Date.now() - started,
    results,
  }
}
