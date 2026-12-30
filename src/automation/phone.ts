// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { AutomationFault, checkContext, invalid, isRecord } from '../common/automation/protocol'
import type { AutomationContext } from '../common/automation/protocol'
import type { ReadCheckpoint } from '../common/automation/desktopWorkflow'
import { captureCheckpoint } from './checkpointControls'
import type { PhonePlatform } from '../common/automation/phone'
import type { PhoneRole } from './clientIdentity'
import type { Recording } from '../common/automation/recording'
import { defaultWaitMs, type StepReport, type WorkflowStep } from '../common/automation/workflow'
import { workflowEmulatorSerial } from '../common/automation/workflowEmulator'
import { dispatchLink } from './workflowLink'
import { mappedApp, mappedControl, type WorkflowProject } from '../common/automation/workflowProject'
import { assertText, mappedControlId, pointerParams, recordedAction, StepFailure } from './phoneSteps'
import type { PhoneParams, StepParams } from './phoneSteps'
import { elementsFor, layoutMatches, phoneControlLayout, phoneLayout, phoneWaitLayout, recordableTarget } from './phoneLayout'
import { clickableIndex, WaitFailure, waitForPage } from './phoneWait'
import type { PhoneElement, PhoneLayout } from './phoneLayout'
import { projectedTap, type TapFrame } from './phoneHit'
import { childContext, malformed, PhoneSession, resolveApp } from './phoneSession'
import type { PhoneLease, PhoneRequest, WorkflowTarget } from './phoneSession'

export interface PhonePresentation {
  annotate?: (bytes: Uint8Array, frame: { width: number; height: number }, elements: PhoneElement[]) => Uint8Array
  ids?: { next: number }
}

export type StepObserver = (lease: PhoneLease, context: AutomationContext) => Promise<void>
interface StepOptions {
  linkResult?: (link: NonNullable<StepReport['link']>) => void
  before?: StepObserver
  mark?: (phase: 'delayStart' | 'delayEnd' | 'actionStart') => void
  target?: WorkflowTarget
  project?: WorkflowProject
  device: string
  variables: Record<string, string>
  image: boolean
  deadline: number
  signal: AbortSignal
  pinned: boolean
  returnScreen: boolean
}

interface Observation extends TapFrame {
  lease: PhoneLease
  frame: string
  expires: number
  layout?: PhoneLayout
  elements: PhoneElement[]
}
// Older services can reject apps.top or the withDisplay parameter during
// request validation, before they reach the operation handler.
function resourceReadFailure(error: unknown): never {
  if (error instanceof AutomationFault && error.code === 'INVALID_ARGUMENT')
    throw new AutomationFault('UNSUPPORTED', 'Android resource taps require foreground app and display reads')
  throw error
}

function observeAgain(): never {
  throw new AutomationFault(
    'INVALID_ARGUMENT',
    'The previous screen is missing, expired or changed. Call phone_observe before acting.',
  )
}
async function pause(delayMs: number, c: AutomationContext) {
  try {
    await delay(Math.max(1, Math.min(delayMs, c.deadline - Date.now())), undefined, { signal: c.signal })
  } catch {
    checkContext(c)
  }
  checkContext(c)
}
function swipe(width: number, height: number, direction: string) {
  const dx = direction === 'left' ? -0.27 : direction === 'right' ? 0.27 : 0
  const dy = direction === 'up' ? -0.27 : direction === 'down' ? 0.27 : 0
  return {
    x: Math.floor(width * (0.5 - dx)),
    y: Math.floor(height * (0.5 - dy)),
    toX: Math.floor(width * (0.5 + dx)),
    toY: Math.floor(height * (0.5 + dy)),
    durationMs: 350,
  }
}

export class PhoneController {
  private session: PhoneSession
  private ids: { next: number }
  private latest?: Observation
  private busy = false
  private closed = false
  private idle?: ReturnType<typeof setTimeout>
  private readonly shutdown = new AbortController()
  constructor(
    call: PhoneRequest,
    platforms: readonly PhonePlatform[],
    private options: PhonePresentation & {
      onIdle?: () => void
      role?: PhoneRole
      workflowPreview?: boolean
    } = {},
  ) {
    this.session = new PhoneSession(call, platforms, options.role ?? 'interactive')
    this.ids = options.ids ?? { next: 1 }
  }
  workflowTarget(device: string, deadline: number, signal: AbortSignal) {
    return this.exclusive(deadline, signal, c => this.session.workflowTarget(device, c))
  }
  async afterStep(device: string, deadline: number, signal: AbortSignal, observe: StepObserver) {
    return this.exclusive(deadline, signal, async c => {
      const lease = await this.session.ensure(device, c, true)
      await observe(lease, c)
    })
  }
  async evidence(device: string, deadline: number, signal: AbortSignal) {
    return this.exclusive(deadline, signal, async (c) => {
      const lease = await this.session.ensure(device, c, true)
      return this.observe(lease, { image: true }, c)
    })
  }
  async checkpoint(
    device: string, deadline: number, signal: AbortSignal, read: ReadCheckpoint, controls?: WorkflowProject['controls'],
  ) {
    return this.exclusive(deadline, signal, async c => {
      const lease = await this.session.ensure(device, c, true)
      checkContext(c)
      const result = await captureCheckpoint(this.call, lease, c, read, controls)
      checkContext(c)
      return { ...result, platform: lease.platform }
    })
  }
  async failureImage(device: string, deadline: number, signal: AbortSignal) {
    return this.exclusive(deadline, signal, async (c) => {
      const lease = await this.session.ensure(device, c, true)
      // Reuse only the original session. No second hierarchy or annotation.
      const { bytes } = await this.capture({ session: lease.session }, c)
      checkContext(c)
      return bytes
    })
  }
  forgetScreen() {
    this.latest = undefined
  }
  private get call() {
    return this.session.call
  }

  private async exclusive<T>(
    deadline: number,
    signal: AbortSignal,
    execute: (context: AutomationContext) => Promise<T>,
  ) {
    if (this.closed) throw new AutomationFault('CANCELLED', 'Phone connection closed')
    if (this.busy) throw new AutomationFault('BUSY', 'Wait for the previous phone operation to finish')
    const context = {
      ...this.session.identity,
      deadline,
      signal: AbortSignal.any([signal, this.shutdown.signal]),
    }
    this.busy = true
    clearTimeout(this.idle)
    try {
      checkContext(context)
      return await execute(context)
    } finally {
      this.busy = false
      if (this.closed) this.cleanup()
      else if (this.session.identity.clientRole === 'interactive') {
        this.idle = setTimeout(() => {
          this.cleanup()
          this.options.onIdle?.()
        }, 90000)
        this.idle.unref()
      }
    }
  }

  run(name: string, p: PhoneParams, deadline: number, signal: AbortSignal, recorder?: Recording) {
    const start = Date.now()
    return this.exclusive(deadline, signal, async (context) => {
      if (name === 'phone_list')
        return p.statusOnly ? this.call('doctor', {}, context) : this.session.list(context, this.options.workflowPreview)
      const previous = this.latest
      this.latest = undefined
      const needsScreen = ['phone_tap', 'phone_swipe', 'phone_type'].includes(name)
      if (
        needsScreen &&
        (!previous ||
          Date.now() >= previous.expires ||
          (p.device !== undefined && previous.lease.device !== p.device))
      )
        observeAgain()
      const lease = await this.session.ensure(p.device, context)
      if (needsScreen && previous?.lease !== lease) observeAgain()
      if (name === 'phone_observe') return this.observe(lease, p, context)
      // An unconfirmed write might still appear on the next screen.
      if (name === 'phone_type' && p.text) recorder?.excludeInput(p.text)
      const result =
        name === 'phone_wait'
          ? await this.wait(lease, p, context)
          : await this.act(name, p, lease, previous, context)
      if (recorder) {
        const action = recordedAction(name, p, previous)
        if (action) {
          const target =
            name === 'phone_tap' && p.id !== undefined && previous?.layout
              ? recordableTarget(
                  previous.layout,
                  previous,
                  previous.elements.findIndex((item) => item.id === p.id),
                  lease.device,
                )
              : undefined
          recorder.add(action, { start, end: Date.now(), target })
        }
      }
      return result
    })
  }

  step(step: WorkflowStep, options: StepOptions) {
    const { device, variables, image, deadline, signal, pinned, returnScreen } = options
    return this.exclusive(deadline, signal, async (c) => {
      this.latest = undefined
      if (step.delayMs) {
        options.mark?.('delayStart')
        try {
          await pause(step.delayMs, c)
        } finally {
          options.mark?.('delayEnd')
        }
      }
      const lease = await this.session.ensure(device, c, pinned, options.target)
      checkContext(c)
      if (options.target && lease.platform !== options.target.platform)
        throw new AutomationFault('UNAVAILABLE', 'Workflow target platform changed')
      const appName = (target: { name: string } | { app: string }) => {
        if ('name' in target) return target.name
        const id = mappedApp(options.project, target.app, lease.platform)
        if (!id) invalid('Missing project app mapping')
        return id
      }
      if (options.before) {
        await options.before(lease, c)
        checkContext(c)
        await this.session.ensure(device, c, true, options.target)
        checkContext(c)
      }
      options.mark?.('actionStart')
      const p: StepParams = { device, image }
      switch (step.action) {
        case 'observe':
          return this.observe(lease, p, c)
        case 'wait':
          return this.wait(lease, { ...p, text: step.text }, childContext(c, step.timeoutMs ?? defaultWaitMs))
        case 'wait_clickable':
        case 'wait_gone':
          return this.waitForCondition(lease, step, options, childContext(c, step.timeoutMs ?? defaultWaitMs))
        case 'pause':
          await pause(step.ms, c)
          // Even a final pause can outlive the selected AVD and its lease.
          if (workflowEmulatorSerial(device)) await this.session.ensure(device, c, true, options.target)
          return returnScreen ? this.observe(lease, p, c) : undefined
        case 'assert_text':
        case 'assert_not_text': {
          const layout = await this.layout(lease, c)
          checkContext(c)
          assertText(layout, step.text, step.action === 'assert_text')
          return returnScreen ? this.observe(lease, p, c, undefined, layout) : undefined
        }
        case 'assert_app': {
          const top = await this.call('apps.top', { device }, c)
          checkContext(c)
          if (!isRecord(top) || typeof top.name !== 'string' || !top.name) malformed()
          if (top.name !== appName(step)) throw new StepFailure('ASSERTION_FAILED', 'Unexpected foreground app')
          return returnScreen ? this.observe(lease, p, c) : undefined
        }
        case 'tap':
        case 'swipe':
        case 'scroll':
        case 'type': {
          // Sample a fresh frame after any delay. Never persist a transient ID or
          // reuse an earlier run's dimensions, frame or target.
          let layout: PhoneLayout | undefined
          if ('control' in step) {
            const selector = mappedControl(options.project, step.control, lease.platform)
            if (!selector) throw new AutomationFault('NOT_FOUND', 'Missing control mapping')
            if ('resourceId' in selector) p.resourceId = selector.resourceId
            else p.selector = selector
          } else if ('resourceId' in step) p.resourceId = step.resourceId
          if (p.resourceId) {
            await this.requireResourceApp(lease, p.resourceId, c)
            layout = await this.layout(lease, c, p.resourceId)
          } else if (p.selector) {
            layout = await this.layout(lease, c, undefined, true)
          }
          await this.observe(lease, { image: false }, c, undefined, layout)
          const previous: Observation = this.latest!
          this.latest = undefined
          if (step.action === 'type') p.text = variables[step.variable]
          else if ('control' in step) {
            if (p.selector) p.id = mappedControlId(previous, p.selector)
            else if (p.resourceId) Object.assign(p, pointerParams({ action: 'tap', resourceId: p.resourceId }, previous))
            else malformed()
          } else Object.assign(p, pointerParams(step, previous))
          return this.act('phone_' + step.action, p, lease, previous, c)
        }
        case 'key':
          p.key = step.key
          break
        case 'open_link':
          if (!options.linkResult) invalid('Links require a confirmed workflow')
          await dispatchLink(step, appName(step), variables, lease, options.target?.link, this.call, c, options.linkResult)
          return
        case 'open_app':
          p.name = appName(step)
          p.exactBundle = 'app' in step
          break
      }
      return this.act('phone_' + step.action, p, lease, undefined, c)
    })
  }

  close() {
    this.closed = true
    this.shutdown.abort()
    clearTimeout(this.idle)
    if (!this.busy) this.cleanup()
  }
  async release() {
    clearTimeout(this.idle)
    this.latest = undefined
    await this.session.release()
  }
  private cleanup() {
    void this.release().catch(() => {
      process.stderr.write('Phone session cleanup unconfirmed. Check the Scrcpy Plus session.\n')
    })
  }

  private async requireResourceApp(lease: PhoneLease, id: string, c: AutomationContext) {
    if (lease.platform !== 'android')
      throw new AutomationFault('UNSUPPORTED', 'Resource ID taps require Android')
    const top = await this.call('apps.top', { device: lease.device }, c).catch(resourceReadFailure)
    if (!isRecord(top) || !top.name || top.name !== id.split(':')[0])
      throw new StepFailure('ASSERTION_FAILED', 'Unexpected foreground app for Android resource')
  }

  private async layout(lease: PhoneLease, c: AutomationContext, resourceId?: string, regions = false) {
    const read = this.call('layout.dump', { device: lease.device, withDisplay: true }, c)
    const data = await (resourceId ? read.catch(resourceReadFailure) : read)
    if (
      resourceId &&
      isRecord(data) &&
      isRecord(data.artifact) &&
      data.artifact.width === undefined &&
      data.artifact.height === undefined
    )
      throw new AutomationFault('UNSUPPORTED', 'Android resource taps require layout display metadata')
    try {
      return regions ? phoneControlLayout(lease.platform, data) : phoneLayout(lease.platform, data, resourceId)
    } catch {
      throw new AutomationFault(
        'UNAVAILABLE',
        'Cannot read a reliable UI hierarchy. Observe the screen again.',
      )
    }
  }

  private async capture(params: { session: string; afterAction?: string }, c: AutomationContext) {
    const capture = await this.call('screen.capture', params, childContext(c, 5000))
    if (!isRecord(capture) || !isRecord(capture.frame) || !(capture.bytes instanceof Uint8Array)) malformed()
    const { frameId, width, height, rotation, stale, sessionId } = capture.frame
    if (
      sessionId !== params.session ||
      typeof frameId !== 'string' ||
      stale !== false ||
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      (rotation !== undefined && (typeof rotation !== 'number' || ![0, 90, 180, 270].includes(rotation))) ||
      ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 16384)
    )
      malformed()
    return { frameId, width, height, rotation, bytes: capture.bytes }
  }

  private async observe(
    lease: PhoneLease,
    p: PhoneParams,
    c: AutomationContext,
    afterAction?: string,
    knownLayout?: PhoneLayout,
    knownFrame?: Awaited<ReturnType<PhoneController['capture']>>,
  ) {
    const params = {
      session: lease.session,
      ...(afterAction ? { afterAction } : {}),
    }
    // Wait for a genuinely newer presentation before sampling the UI tree.
    if (afterAction) await this.call('screen.capture', params, childContext(c, 4500))
    let layout = knownLayout,
      warning: string | undefined
    if (!layout) {
      const budget = Math.max(1, Math.min(5500, Math.floor((c.deadline - Date.now()) * 0.6)))
      try {
        layout = await this.layout(lease, childContext(c, budget))
      } catch (error) {
        checkContext(c)
        if (
          !(error instanceof AutomationFault) ||
          error.outcome === 'unknown' ||
          !['UNSUPPORTED', 'UNAVAILABLE', 'TIMEOUT', 'NOT_FOUND'].includes(error.code)
        )
          throw error
        warning = 'No UI hierarchy. Use screenshot pixels or observe again.'
      }
    }
    checkContext(c)
    const issued = Date.now()
    const capture = knownFrame ?? await this.capture(params, c)
    const { frameId, width, height } = capture
    let elements: PhoneElement[] = []
    if (layout) {
      try {
        elements = elementsFor(layout, { width, height }, this.ids.next)
      } catch {
        if (knownLayout) observeAgain()
        layout = undefined
        warning = 'Display geometry changed. Observe again to obtain control IDs.'
      }
    }
    let bytes = capture.bytes,
      annotated = false
    if (this.options.annotate && p.image !== false && elements.length) {
      try {
        bytes = this.options.annotate(bytes, { width, height }, elements)
        annotated = true
      } catch {
        warning = 'Unmarked image. Use the control IDs in the element list.'
      }
    }
    checkContext(c)
    this.ids.next += elements.length
    this.latest = {
      lease,
      frame: frameId,
      width,
      height,
      rotation: capture.rotation,
      expires: issued + 60000,
      elements,
      layout,
    }
    const labels = new Set(elements.map((e) => e.label))
    return {
      device: lease.device,
      frame: { width, height, annotated },
      elements,
      text: layout?.text.filter((label) => !labels.has(label)) ?? [],
      ...(layout?.truncated ? { truncated: true } : {}),
      ...(warning ? { warning } : {}),
      ...(p.image === false ? {} : { bytes }),
    }
  }

  private async waitForCondition(
    lease: PhoneLease,
    step: Extract<WorkflowStep, { action: 'wait_clickable' | 'wait_gone' }>,
    options: StepOptions,
    context: AutomationContext,
  ) {
    const selector = 'control' in step
      ? mappedControl(options.project, step.control, lease.platform)
      : step.text.replace(/\s+/g, ' ').trim().toLowerCase()
    if (!selector) throw new WaitFailure('unmapped')
    const resource = typeof selector !== 'string' && 'resourceId' in selector ? selector.resourceId : undefined
    const { device } = lease
    const sample = async (c: AutomationContext) => {
      if (resource) {
        await this.requireResourceApp(lease, resource, c)
        checkContext(c)
      }
      const data = await this.call('layout.dump', { device, withDisplay: true }, c)
      checkContext(c)
      const layout = phoneWaitLayout(lease.platform, data, resource, step.action === 'wait_gone' ? selector : undefined)
      if (typeof layout === 'string') return layout
      let frame
      if (step.action === 'wait_clickable' && typeof selector !== 'string') {
        const index = clickableIndex(layout, selector)
        if (typeof index === 'string') return index
        frame = await this.capture({ session: lease.session }, c)
        checkContext(c)
        const tap = projectedTap(layout, frame, index)
        if (tap === 'ambiguous') return 'obscured' as const
        if (tap === 'unreachable') return tap
      } else if (resource) {
        // A different foreground app may also lack the requested resource.
        checkContext(c)
        await this.requireResourceApp(lease, resource, c)
      }
      if (!options.returnScreen) return {}
      const screen = await this.observe(lease, { image: options.image }, c, undefined, layout, frame)
      if (this.session.identity.clientRole === 'workflow') this.latest = undefined
      return { screen }
    }
    return waitForPage(context, c => sample(c).catch(error => {
      if (error instanceof StepFailure) return 'wrong-app' as const
      throw error
    }), async c => {
      // The session and the discovery snapshot must still be the original
      // ones after every sample, including the one that would end the wait.
      try {
        await this.session.ensure(device, c, true, options.target)
      } catch (error) {
        if (error instanceof AutomationFault && error.code === 'UNAVAILABLE') throw new WaitFailure('disconnected')
        throw error
      }
    }).catch(error => {
      this.latest = undefined
      throw error
    })
  }

  private async wait(lease: PhoneLease, p: PhoneParams, c: AutomationContext) {
    const needle = p.text!.trim().toLowerCase()
    for (;;) {
      checkContext(c)
      const layout = await this.layout(lease, c)
      if (
        layout.text.some((label) => label.toLowerCase().includes(needle)) ||
        layout.controls.some((node) => node.label.toLowerCase().includes(needle))
      ) {
        return this.observe(lease, p, c, undefined, layout)
      }
      await pause(400, c)
    }
  }

  private async act(
    name: string,
    p: StepParams,
    lease: PhoneLease,
    previous: Observation | undefined,
    c: AutomationContext,
  ) {
    const session = lease.session
    let operation: string, params: Record<string, unknown>
    switch (name) {
      case 'phone_tap': {
        if (!previous) observeAgain()
        let { x, y } = p
        if (p.id !== undefined) {
          const index = previous.elements.findIndex((item) => item.id === p.id)
          if (index < 0 || !previous.layout) observeAgain()
          const current = await this.layout(lease, c, p.resourceId, !!p.selector)
          if (p.selector && mappedControlId({ ...previous, layout: current }, p.selector) !== p.id) observeAgain()
          if (!layoutMatches(previous.layout, current)) observeAgain()
          if (p.resourceId) {
            // The visible control list is bounded and coalesces identical
            // bounds. Compare the full trees before dispatching a resource tap.
            if (!current.android || current.android.fingerprint !== previous.layout.android?.fingerprint)
              observeAgain()
            await this.requireResourceApp(lease, p.resourceId, c)
          }
          const tap = projectedTap(current, previous, index)
          if (typeof tap === 'string')
            throw new AutomationFault('UNAVAILABLE', 'Cannot verify the control at this resolution')
          x = tap.position.x
          y = tap.position.y
        }
        if (x === undefined || y === undefined || x >= previous.width || y >= previous.height)
          invalid('Tap must be inside the latest screenshot')
        operation = 'input.tap'
        params = { session, frame: previous.frame, x, y }
        break
      }
      case 'phone_swipe':
      case 'phone_scroll':
        if (!previous) observeAgain()
        operation = name === 'phone_scroll' ? 'input.scroll' : 'input.swipe'
        params = {
          session,
          frame: previous.frame,
          ...(p.gesture
            ? { x: p.x, y: p.y, ...p.gesture }
            : swipe(previous.width, previous.height, p.direction!)),
        }
        break
      case 'phone_type':
        // When focus was observable, refuse to type into a different field after
        // navigation, scrolling or a keyboard transition.
        if (previous?.layout && previous.elements.some((e) => e.focused)) {
          const current = await this.layout(lease, c)
          if (!layoutMatches(previous.layout, current)) observeAgain()
        }
        operation = 'input.text'
        params = { session, text: p.text }
        break
      case 'phone_key':
      case 'phone_home':
      case 'phone_back':
        if (name === 'phone_back' && lease.platform === 'ios')
          throw new AutomationFault(
            'UNSUPPORTED',
            'iOS has no system Back key. Tap the visible back control.',
          )
        operation = 'input.key'
        params = {
          session,
          key: p.key ?? (name === 'phone_home' ? 'home' : 'back'),
        }
        break
      case 'phone_open_app':
        operation = 'apps.start'
        params = await resolveApp(this.call, lease, p.name!, c, p.exactBundle)
        break
      default:
        invalid('Unknown phone tool')
    }
    checkContext(c)
    if (previous && operation.startsWith('input.') && params.frame && Date.now() >= previous.expires)
      observeAgain()
    const result = await this.call(operation, params, c)
    // Nothing below this boundary may cause a second input. Report an acknowledged
    // action separately from failure to capture a subsequent screen.
    const token =
      isRecord(result) && typeof result.observationToken === 'string' ? result.observationToken : undefined
    if (operation === 'apps.start' ? !isRecord(result) || result.completed !== true : !token)
      throw new AutomationFault(
        'OUTCOME_UNKNOWN',
        'Action unconfirmed. Check the phone before retrying.',
        'unknown',
      )
    try {
      await pause(operation === 'apps.start' ? 450 : 150, c)
      return {
        action: 'completed',
        ...(await this.observe(lease, p, c, token)),
      }
    } catch {
      return {
        device: lease.device,
        action: 'completed',
        observed: false,
        warning:
          'Action acknowledged, new screen unavailable. Call phone_observe to verify. Do not repeat the action.',
      }
    }
  }
}
