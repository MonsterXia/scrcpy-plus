// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { phoneControlLayout, type Bounds } from '../../automation/phoneLayout'
import { childContext, type PhoneLease, type PhoneRequest } from '../../automation/phoneSession'
import { scriptVersion } from '../../automation/baselineFile'
import { phonePlatforms, type PhonePlatform } from '../../common/automation/phone'
import { checkContext, invalid, isRecord, type AutomationContext } from '../../common/automation/protocol'
import { androidId, parseProject } from '../../common/automation/workflowProject'
import { reportSteps } from '../../common/automation/workflowVerdict'
import type { Workflow, WorkflowReport } from '../../common/automation/workflow'
import type { WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import type { PageGrant, PagePair, PageSample, PageTrace } from '../../common/automation/pageMap'

export function pageGrant(value: unknown, devices: string[]): PageGrant | undefined {
  if (value === undefined) return
  if (!isRecord(value) || Object.keys(value).some(k => !['device', 'platform', 'app', 'connection'].includes(k))) invalid()
  const { device, app, connection } = value
  const platform = phonePlatforms.find(p => p === value.platform)
  if (!platform || typeof device !== 'string' || !devices.includes(device) || typeof app !== 'string' ||
      typeof connection !== 'string' || !connection.trim() || connection.length > 4096) invalid()
  parseProject({ apps: { selected: { [platform]: app } } })
  return { device, platform, app, connection }
}

export type PageReaderFactory = (session: string, context: AutomationContext) => PageReader | undefined
export interface PageReader {
  connection?: string
  platform: PhonePlatform
  current(): boolean
  top?(signal: AbortSignal): Promise<unknown>
  read(signal: AbortSignal): Promise<unknown>
}

// No arbitrary class names, iOS accessibility names, text, values, checked
// states or exact coordinates. Bucket the position of standard controls and
// deduplicate repeated list rows. Only qualified Android IDs are structural.
const structuralRole = /^(?:Button|ImageButton|CheckBox|RadioButton|Switch|Tab|TabItem|Link|Cell|Slider|Image|ImageView|MenuItem|Segment|Toggle|NavigationBar|ToolBar|List|ListItem|ScrollView|Table|CollectionView|WebView|Text|TextView|StaticText)$/
function structure(grant: PageGrant, data: unknown): PageSample {
  const features: [string, string, Bounds | undefined][] = []
  let outside = false
  let owned = grant.platform !== 'android'
  const layout = phoneControlLayout(grant.platform, data, {
    appId: grant.app, resources: new Map(), observe() {},
    structure({ role, bounds, hidden, sensitive }, owner, resource) {
      if (hidden) return
      if (owner && owner !== grant.app) outside = true
      if (owner === grant.app) owned = true
      if (sensitive) return
      const id = grant.platform === 'android' && owner === grant.app && resource?.startsWith(grant.app + ':id/') &&
        resource.length <= 255 && androidId.test(resource) ? resource : ''
      if (id || structuralRole.test(role))
        features.push([structuralRole.test(role) ? role : '', id, bounds])
    },
  })
  if (outside || !owned) return { missing: 'outside' }
  if (!layout.hitboxes || layout.truncated) return { missing: 'incomplete' }
  const parts = new Set<string>()
  for (const [role, id, bounds] of features) {
    if (!bounds || !bounds.every(Number.isFinite)) continue
    const [x, y, right, bottom] = bounds
    if (x >= right || y >= bottom || right <= 0 || bottom <= 0 || x >= layout.width || y >= layout.height) continue
    const column = Math.max(0, Math.min(2, Math.floor((x + right) * 1.5 / layout.width)))
    const row = Math.max(0, Math.min(3, Math.floor((y + bottom) * 2 / layout.height)))
    parts.add(JSON.stringify([role, id, column, row]))
  }
  if (!parts.size) return { missing: 'incomplete' }
  return { key: createHash('sha256').update(JSON.stringify([grant.platform, grant.app, [...parts].sort()])).digest('hex') }
}

export async function capturePage(
  grant: PageGrant, source: PageReader, signal: AbortSignal,
): Promise<{ sample: PageSample; data?: unknown }> {
  const current = () => !signal.aborted && source.platform === grant.platform &&
    source.connection === grant.connection && source.current()
  try {
    if (!current()) return { sample: { missing: 'changed' } }
    if (!source.top) return { sample: { missing: 'unavailable' } }
    const first = await source.top(signal)
    if (!current()) return { sample: { missing: 'changed' } }
    if (!isRecord(first) || first.name !== grant.app) return { sample: { missing: 'outside' } }
    const data = await source.read(signal)
    if (!current()) return { sample: { missing: 'changed' } }
    const last = await source.top(signal)
    if (!current()) return { sample: { missing: 'changed' } }
    if (!isRecord(last) || last.name !== grant.app || last.pid !== first.pid)
      return { sample: { missing: 'outside' } }
    try {
      const sample = structure(grant, data)
      return 'key' in sample ? { sample, data } : { sample }
    } catch {
      return { sample: { missing: 'incomplete' } }
    }
  } catch {
    return { sample: { missing: 'unavailable' } }
  }
}

export class WorkflowPages {
  private pairs = new Map<number, PagePair>()
  readonly device: string
  private pending?: { pair: PagePair; at: number }
  constructor(readonly grant: PageGrant, private reader: PageReaderFactory, private script: Workflow) {
    this.device = grant.device
  }

  // The workflow may have to find a button and verify the layout again after
  // the initial sample. Those existing reads can invalidate an attribution,
  // but can never create one. Stop checking before the post-action observation.
  watch(request: PhoneRequest): PhoneRequest {
    return async (operation, params, context) => {
      const before = this.pending
      if (before && (operation.startsWith('input.') || operation === 'apps.start')) {
        this.pending = undefined
        if (performance.now() - before.at > 1200) before.pair.before = { missing: 'changed' }
      }
      const result = await request(operation, params, context)
      const sample = before?.pair.before
      if (before && this.pending === before && sample && 'key' in sample) {
        if (operation === 'apps.top' && (!isRecord(result) || result.name !== this.grant.app))
          before.pair.before = { missing: 'outside' }
        if (operation === 'layout.dump') {
          try {
            const current = structure(this.grant, result)
            if (!('key' in current) || current.key !== sample.key) before.pair.before = { missing: 'changed' }
            else before.at = performance.now()
          } catch { before.pair.before = { missing: 'incomplete' } }
        }
      }
      return result
    }
  }

  async sample(index: number, phase: keyof PagePair, lease: PhoneLease, context: AutomationContext) {
    this.pending = undefined
    const pair = this.pairs.get(index) ?? {}
    this.pairs.set(index, pair)
    pair[phase] = { missing: 'unavailable' }
    const { device, grant } = this
    if (device !== lease.device || lease.platform !== grant.platform) return
    const c = childContext(context, 5000)
    const signal = AbortSignal.any([c.signal, AbortSignal.timeout(Math.max(1, c.deadline - Date.now()))])
    const settle = async (): Promise<PageSample> => {
      checkContext({ ...c, signal })
      // The local adapter is pinned to the original lease and its cancellation
      // signal. A fresh by-key service lookup could switch attachments.
      const source = this.reader(lease.session, { ...c, signal })
      if (!source) return { missing: 'changed' }
      const first = (await capturePage(grant, source, signal)).sample
      if (phase === 'before' || !('key' in first)) return first
      await delay(150, undefined, { signal })
      const next = (await capturePage(grant, source, signal)).sample
      return 'key' in next && first.key !== next.key ? { missing: 'changed' } : next
    }
    // No retry, session reacquisition or change to the action's verdict.
    try {
      const stop = new Promise<undefined>(resolve => signal.addEventListener('abort', () => resolve(undefined), { once: true }))
      const sample = await Promise.race([stop, settle()])
      if (sample && !signal.aborted) {
        pair[phase] = sample
        const { action } = this.script.steps[index - 1]
        if (phase === 'before' && 'key' in sample &&
            !['wait', 'wait_clickable', 'wait_gone', 'pause', 'observe'].includes(action))
          this.pending = { pair, at: performance.now() }
      }
    } catch { /* Optional observation unavailable. */ }
  }

  trace(script: Workflow, report: WorkflowReport, info: WorkflowRunInfo): PageTrace {
    const { platform, app } = this.grant
    const row = report.results.find(r => r.device === this.device)!
    return {
      source: 'workflow', platform, app, version: scriptVersion(script), runId: info.id,
      ...(info.retryOf !== undefined && { retryOf: info.retryOf }),
      events: reportSteps(row).map(step => ({
        index: step.index, action: step.action,
        state: !('ok' in step) ? 'skipped' : step.ok ? 'ok' : step.code === 'CANCELLED' ? 'cancelled' : 'failed',
        ...this.pairs.get(step.index),
      })),
    }
  }
}

export function recordedPages(map: { grant: PageGrant; pairs: Map<number, PagePair> }, script: Workflow,
  offset: number): PageTrace {
  const { platform, app } = map.grant
  return {
    source: 'recording', platform, app, version: scriptVersion(script),
    events: script.steps.slice(offset).map((step, i) => ({
      index: offset + i + 1, action: step.action, state: 'recorded', ...map.pairs.get(i),
    })),
  }
}
