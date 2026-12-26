// SPDX-License-Identifier: MIT
import { AutomationFault, checkContext, isRecord, MAX_IMAGE_BYTES } from '../common/automation/protocol'
import type { DeviceReport, StepReport, WorkflowReport, WorkflowRun } from '../common/automation/workflow'
import type { FailureImage, ReadCheckpoint, WorkflowCheckpoint } from '../common/automation/desktopWorkflow'
import type { PhoneController } from './phone'
import { StepFailure } from './phoneSteps'

interface RunOptions {
  deadline: number
  signal: AbortSignal
  controller: (device: string) => PhoneController
  interactive?: boolean
  failureImages?: FailureImage[]
  checkpoint?: WorkflowCheckpoint
  readCheckpoint?: ReadCheckpoint
  progress?: (device: string, completed: number) => void
}
interface Result extends DeviceReport {
  screen?: Record<string, unknown>
}

function failedStep(error: unknown): Pick<StepReport, 'code' | 'message' | 'outcome'> {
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

// Parallelism is across devices only. A worker owns its controller for the
// whole script, including waits and cleanup. No failed action is retried.
export async function runWorkflow(run: WorkflowRun, options: RunOptions): Promise<WorkflowReport> {
  const started = Date.now()
  const {
    devices,
    script: { steps },
    parallelism,
    variables,
  } = run
  const { deadline, signal, interactive = false } = options
  const results: Result[] = new Array(devices.length)
  let next = 0
  let bytesLeft = MAX_IMAGE_BYTES

  function attachScreen(result: Result, screen: Record<string, unknown>) {
    if (screen.bytes instanceof Uint8Array) {
      if (screen.bytes.byteLength > bytesLeft) {
        delete screen.bytes
        screen.imageOmitted = true
      } else bytesLeft -= screen.bytes.byteLength
    }
    result.screen = screen
  }

  // Wait only on the device that just completed this step. Never retry a
  // user action or let image collection change the step's verdict.
  async function capture(phone: PhoneController, row: WorkflowCheckpoint['frames'][number]) {
    try {
      const until = Math.min(deadline, Date.now() + 5000)
      const { metadata, png } = await phone.checkpoint(row.device, until, signal, options.readCheckpoint!)
      if (!png.length || png.length > bytesLeft) {
        row.shot = { status: 'unavailable' }
        return
      }
      bytesLeft -= png.length
      row.shot = { status: 'captured', metadata, png: Uint8Array.from(png) }
    } catch (error) {
      const code = error instanceof AutomationFault ? error.code : undefined
      row.shot = { status: signal.aborted || code === 'CANCELLED' ? 'cancelled' :
        code === 'TIMEOUT' ? 'timeout' : code === 'NOT_FOUND' ? 'disconnected' : 'unavailable' }
    }
  }

  async function execute(device: string): Promise<Result> {
    const start = Date.now()
    const result: Result = {
      device,
      passed: false,
      elapsedMs: 0,
      steps: [],
      skipped: steps.length,
    }
    let phone: PhoneController | undefined
    try {
      options.progress?.(device, 0)
      for (const [i, step] of steps.entries()) {
        const since = Date.now()
        const entry: StepReport = {
          index: i + 1,
          action: step.action,
          elapsedMs: 0,
          ok: false,
        }
        try {
          checkContext({ clientId: '', deadline, signal })
          phone ??= options.controller(device)
          const image = run.image && i === steps.length - 1
          const screen: Record<string, unknown> | undefined = await phone.step(step, {
            device,
            variables,
            image,
            deadline,
            signal,
            pinned: i > 0,
            returnScreen: interactive || image,
          })
          if (isRecord(screen) && screen.observed === false)
            throw new AutomationFault('UNAVAILABLE', 'Screen after action unavailable', 'completed')
          if ((interactive || image) && isRecord(screen)) attachScreen(result, screen)
          entry.ok = true
        } catch (error) {
          Object.assign(entry, failedStep(error))
          // A failed assertion is read-only. Keep its original result even if
          // the optional diagnostic screenshot cannot be captured.
          if (phone && entry.code === 'ASSERTION_FAILED' && !signal.aborted) {
            const until = Math.min(deadline, Date.now() + 6000)
            if (options.failureImages && bytesLeft > 0) {
              const bytes = await phone.failureImage(device, until, signal).catch(() => undefined)
              if (bytes?.length && bytes.length <= Math.min(bytesLeft, 8 * 1024 * 1024)) {
                bytesLeft -= bytes.length
                options.failureImages.push({ device, index: entry.index, png: Uint8Array.from(bytes) })
              }
            } else if (run.image) {
              const screen = await phone.evidence(device, until, signal).catch(() => undefined)
              if (screen) attachScreen(result, screen)
            }
          }
        }
        const checkpoint = options.checkpoint
        if (checkpoint && entry.index <= checkpoint.index) {
          const row = checkpoint.frames[devices.indexOf(device)]
          if (entry.code === 'CANCELLED' || (entry.ok && signal.aborted)) row.shot = { status: 'cancelled' }
          else if (entry.index === checkpoint.index) {
            if (entry.ok && phone) await capture(phone, row)
            else row.shot = { status: 'failed' }
          }
        }
        entry.elapsedMs = Date.now() - since
        result.steps.push(entry)
        result.skipped--
        options.progress?.(device, result.steps.length)
        if (!entry.ok) return result
      }
      result.passed = true
      return result
    } finally {
      if (phone && !interactive) {
        try {
          await phone.release()
        } catch {
          result.cleanupFailed = true
          result.passed = false
        }
      }
      result.elapsedMs = Date.now() - start
    }
  }
  async function worker() {
    while (next < devices.length) {
      const i = next++
      results[i] = await execute(devices[i])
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
