// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import type { AnchorIssue, ControlAnchors } from '../common/automation/checkpointAnchors'
import type { CheckpointGuard, ReadCheckpoint } from '../common/automation/desktopWorkflow'
import type { FrameMetadata } from '../common/automation/frames'
import { checkContext, isRecord, type AutomationContext } from '../common/automation/protocol'
import type { ControlSelector, WorkflowProject } from '../common/automation/workflowProject'
import { compatibleFrame, frameBounds, projectedTap } from './phoneHit'
import { IncompleteLayout, phoneControlLayout, type ComparisonLookup, type PhoneLayout } from './phoneLayout'
import { childContext, type PhoneLease, type PhoneRequest } from './phoneSession'
import { mappedRegions } from './phoneSteps'

const sampleMs = 3500
const captureMs = 5000

export function checkpointBudget(controls?: WorkflowProject['controls']) {
  return captureMs + (controls && Object.keys(controls).length ? 2 * sampleMs : 0)
}

interface Page {
  app: string
  pid?: number
  fingerprint: string
  layout: PhoneLayout
  resources: ComparisonLookup['resources']
}

// Keep just a transient fingerprint of the complete page, including static
// text and hidden duplicates. The numbered controls alone cannot prove that
// the same screen was visible on both sides of the fresh frame.
async function sample(
  call: PhoneRequest, { device, platform }: PhoneLease, context: AutomationContext,
  selectors: ControlSelector[], before: boolean,
): Promise<Page | AnchorIssue> {
  // Leave room for the exclusive lease's final context check. An optional
  // lookup timing out must not turn an already captured image into a timeout.
  const c = childContext(context, Math.min(sampleMs, context.deadline - Date.now() - 100))
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), Math.max(1, c.deadline - Date.now()))
  c.signal = AbortSignal.any([c.signal, timeout.signal])
  const stopped = Promise.withResolvers<never>()
  const onAbort = () => stopped.reject(c.signal.reason)
  c.signal.addEventListener('abort', onAbort, { once: true })
  const read = async (op: 'apps.top' | 'layout.dump') => {
    checkContext(c)
    const params = op === 'apps.top' ? { device } : { device, withDisplay: true }
    const result = await Promise.race([call(op, params, c), stopped.promise])
    checkContext(c)
    return result
  }
  try {
    const first = before ? await read('apps.top') : undefined
    const data = await read('layout.dump')
    const top = before ? first : await read('apps.top')
    if (!isRecord(top) || typeof top.name !== 'string' || !top.name.trim()) return 'unavailable'
    if (top.pid !== undefined && (typeof top.pid !== 'number' || !Number.isSafeInteger(top.pid) || top.pid < 0))
      return 'unavailable'
    const resources: ComparisonLookup['resources'] = new Map()
    for (const selector of selectors) {
      if ('resourceId' in selector) resources.set(selector.resourceId, {})
    }
    const layout = phoneControlLayout(platform, data, { appId: top.name, resources, observe() {} })
    if (layout.truncated) return 'truncated'
    if (!layout.hitboxes || !isRecord(data) || !(data.bytes instanceof Uint8Array)) return 'unavailable'
    const fingerprint = createHash('sha256').update(data.bytes).digest('hex')
    checkContext(c)
    return { app: top.name, pid: top.pid, fingerprint, layout, resources }
  } catch (error) {
    return error instanceof IncompleteLayout ? 'truncated' : 'unavailable'
  } finally {
    clearTimeout(timer)
    c.signal.removeEventListener('abort', onAbort)
  }
}

function locate(page: Page, frame: FrameMetadata, selector: ControlSelector): ControlAnchors[string] {
  const { layout } = page
  let node
  if ('resourceId' in selector) {
    if (selector.resourceId.split(':')[0] !== page.app) return 'unavailable'
    const target = page.resources.get(selector.resourceId)?.target
    if (!target) return 'missing'
    if (typeof target === 'string') return target
    node = target
  } else {
    const matches = mappedRegions(layout, selector)
    if (!matches) return 'unavailable'
    if (!matches.length) return 'missing'
    if (matches.length !== 1) return 'ambiguous'
    node = matches[0]
  }
  if (node.duplicate) return 'ambiguous'
  if (!node.bounds || node.sensitive || node.hidden || !node.enabled || !node.actionable) return 'unavailable'
  const tap = projectedTap(layout, frame, layout.controls.indexOf(node))
  if (typeof tap === 'string') return tap === 'ambiguous' ? tap : 'unavailable'
  const [x, y, right, bottom] = frameBounds(node.bounds, layout, frame)
  return { x, y, width: right - x, height: bottom - y }
}

function aligned({ layout }: Page, frame: FrameMetadata) {
  // Harmony exposes oriented display dimensions, but no physical angle.
  return compatibleFrame(layout, frame) && (layout.platform === 'harmony' ||
    (layout.rotation !== undefined && layout.rotation * 90 === frame.rotation))
}

// A hierarchy failure affects only mapped regions. Preserve the original
// checkpoint read and its full budget for fixed regions and global counts.
export async function captureCheckpoint(
  call: PhoneRequest, lease: PhoneLease, context: AutomationContext, read: ReadCheckpoint,
  controls?: WorkflowProject['controls'],
) {
  const aliases = Object.entries(controls ?? {}).map(([key, mapping]) => [key, mapping[lease.platform]] as const)
  const selectors = aliases.flatMap(([, selector]) => selector ? [selector] : [])
  let pin: CheckpointGuard | undefined
  if (selectors.length) {
    try { pin = await read.pin?.(lease.session, context, lease) } catch { pin = undefined }
  }
  const before = pin && await sample(call, lease, context, selectors, true)
  checkContext(context)
  const start = Date.now()
  const capture = childContext(context, captureMs)
  const result = await read(lease.session, capture)
  checkContext(capture)
  const { metadata } = result
  const now = Date.now()
  const fresh = metadata.capturedAt >= start && metadata.capturedAt <= now && now - metadata.capturedAt <= 2000
  let source: Page | AnchorIssue = 'generation'
  if (pin && before && fresh) {
    source = before
    if (typeof before !== 'string') {
      const after = await sample(call, lease, context, selectors, false)
      if (typeof after === 'string') source = after
      else if (!aligned(before, metadata) || !aligned(after, metadata)) source = 'orientation'
      else if (before.app !== after.app || before.pid !== after.pid || before.fingerprint !== after.fingerprint ||
          before.layout.width !== after.layout.width || before.layout.height !== after.layout.height)
        source = 'unstable'
    }
    try { if (!(await pin(metadata))) source = 'generation' } catch { source = 'generation' }
  }
  const anchors: ControlAnchors = {}
  for (const [key, selector] of aliases)
    anchors[key] = !selector ? 'unmapped' : typeof source === 'string' ? source : locate(source, metadata, selector)
  return { ...result, anchors: aliases.length ? anchors : undefined }
}
