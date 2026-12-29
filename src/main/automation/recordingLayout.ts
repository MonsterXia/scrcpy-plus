// SPDX-License-Identifier: MIT
import type { PageGrant, PagePair, PageSample } from '../../common/automation/pageMap'
import type { AssertionSuggestion } from '../../common/automation/desktopWorkflow'
import { setTimeout as delay } from 'node:timers/promises'
import { phoneLayout, recordableTarget, type Bounds } from '../../automation/phoneLayout'
import { androidTouch, compatibleFrame, contains } from '../../automation/phoneHit'
import { capturePage, type PageReader } from './workflowPages'

interface Display {
  width: number
  height: number
  rotation?: number
  geometryEpoch?: number
}
export interface RecordingSource extends Display, PageReader {
  rotation: number
}

// Keep only bounds and eligible selectors. Even an ineligible control must
// veto a hit that overlaps a possible button. Never cache the raw tree.
type Target = ReturnType<typeof recordableTarget>
interface Region {
  bounds: Bounds
  target: Target
}
export interface RecordingLayout {
  target(x: number, y: number, display?: Display): Target
  page?: Page
}

interface Page {
  current: () => boolean
  matches: (display: Display) => boolean
  sample?: PageSample
  text?: PageText
}
interface PageText {
  labels: string[]
  titles: string[]
}

// Use the same case-insensitive substring semantics as assert_text. A new
// label alone (e.g. a toast on an unchanged page) is insufficient evidence.
function changedTitle(device: string, before: PageText, after: PageText) {
  if (!before.labels.some(old => !after.labels.some(label => label.includes(old)))) return
  const serial = device.replace(/^(android|harmony):/, '').normalize('NFKC').toLowerCase()
  return after.titles.find(title => {
    const text = title.normalize('NFKC').toLowerCase()
    if (text.length < 2 || text.length > 64 || !/^[\p{L} ]+$/u.test(text) ||
        /loading|加载中/i.test(text) ||
        text === serial || (serial.length >= 4 && text.includes(serial))) return false
    return !before.labels.some(label => label.includes(text)) &&
      after.labels.filter(label => label.includes(text)).length === 1
  })
}

function project(device: string, source: RecordingSource, result: unknown, recommend: boolean,
  sample?: PageSample): RecordingLayout | undefined {
  const current = () => {
    try { return source.current() } catch { return false }
  }
  // Keep the reason for a gap, never a control or label from an unverified app.
  if (sample && 'missing' in sample)
    return { page: { current, matches: () => true, sample }, target: () => undefined }
  const { platform, width, height, rotation, geometryEpoch } = source
  const layout = phoneLayout(platform, result, undefined, recommend)
  if (
    layout.truncated || !layout.hitboxes ||
    (platform === 'android' && (layout.rotation === undefined || layout.rotation * 90 !== rotation)) ||
    !compatibleFrame(layout, source)
  )
    return
  const targets = new Map(layout.controls.map((node, index) =>
    [node.bounds!, recordableTarget(layout, source, index, device)]))
  const regions: Region[] = layout.hitboxes.map(bounds => ({ bounds, target: targets.get(bounds) }))
  const { width: screenWidth, height: screenHeight } = layout
  // Harmony reports physical touch dimensions. Native mirrors report the
  // painted canvas, which can be downscaled Android video.
  const matches = (display: Display) => platform === 'harmony'
    ? display.width === screenWidth && display.height === screenHeight
    : display.width === width && display.height === height && display.rotation === rotation &&
      display.geometryEpoch === geometryEpoch
  return {
    page: (layout.recordingTitles || sample) && {
      current, matches, sample,
      text: layout.recordingTitles && {
        labels: layout.text.map(label => label.normalize('NFKC').toLowerCase()),
        titles: layout.recordingTitles,
      },
    },
    target(x, y, display) {
      if (!display || !matches(display) || !current()) return
      const point = platform === 'android'
        ? androidTouch({ x, y }, { width, height }, { width: screenWidth, height: screenHeight })
        : { x: Math.min(screenWidth - 1, x * screenWidth), y: Math.min(screenHeight - 1, y * screenHeight) }
      const hits = regions.filter(({ bounds }) => contains(bounds, point))
      if (hits.length === 1) return hits[0].target
    },
  }
}

// Driven by the desktop's recording status poll. Reads are speculative,
// single-flight and never part of a GUI operation or its acknowledgement.
export class RecordingLayouts {
  private pending?: AbortController
  private cached?: { layout: RecordingLayout; until: number; kept?: boolean }
  private transition?: { index: number; before: Page; start: number; candidate?: { text: string; at: number } }
  private pageMap?: { grant: PageGrant; pairs: Map<number, PagePair> }
  private navigation?: { pair: PagePair; current: () => boolean; start: number; candidate?: { key: string; at: number } }
  readonly assertions: AssertionSuggestion[] = []

  constructor(private device: string, private readSource: (device: string, forPages?: boolean) => RecordingSource | undefined,
    private recommend = false, grant?: PageGrant) {
    if (grant) this.pageMap = { grant: { ...grant }, pairs: new Map() }
  }

  afterAction(index: number, before?: Page, suggest = true) {
    if (!before) return
    const start = performance.now()
    const current = before.current()
    if (current && suggest && this.recommend && before.text) this.transition = { index, before, start }
    if (this.pageMap && before.sample) {
      const sample: PageSample = current ? before.sample : { missing: 'changed' }
      const pair = { before: sample }
      this.pageMap.pairs.set(index, pair)
      if ('key' in sample) this.navigation = { pair, current: before.current, start }
    }
  }

  releasePageMap() {
    const result = this.pageMap
    this.pageMap = undefined
    return result
  }

  stopAssertions() {
    this.recommend = false
    this.cancelComparison()
  }

  cancelComparison() {
    this.transition = undefined
    this.navigation = undefined
  }

  // A later event may interrupt the comparison. Retain the confirmed source
  // step but never bridge the gap to a future page or another recording.
  private comparePage(after?: PageSample) {
    const pending = this.navigation
    if (!pending) return
    const now = performance.now()
    if (!pending.current()) pending.pair.after = { missing: 'changed' }
    // Two foreground-checked reads can each consume the 3.5 s read budget.
    // Allow one intervening status poll without extending title comparisons.
    else if (!after || now - pending.start > 7500) pending.pair.after = { missing: 'unavailable' }
    else if ('missing' in after) pending.pair.after = after
    else if (pending.candidate?.key !== after.key) {
      pending.candidate = { key: after.key, at: now }
      return
    } else if (now - pending.candidate.at < 150) return
    else pending.pair.after = after
    this.navigation = undefined
  }

  private compare(after?: Page) {
    this.comparePage(after?.sample)
    const transition = this.transition
    if (!transition) return
    const now = performance.now()
    if (!after?.text || !transition.before.text || now - transition.start > 3500 || !transition.before.current()) {
      this.transition = undefined
      return
    }
    const text = changedTitle(this.device, transition.before.text, after.text)
    if (!text || text !== transition.candidate?.text) {
      transition.candidate = text ? { text, at: now } : undefined
    } else if (now - transition.candidate.at >= 150) {
      // assert_text reads only once. Let the replay wait as long as it took
      // to confirm the new title, even when there is no next recorded action.
      this.assertions.push({ index: transition.index, text, delayMs: Math.ceil(now - transition.start) })
      this.transition = undefined
    }
  }

  get checking() { return !!(this.transition || this.navigation) }

  // Normal status polls supply both samples. Bound the last action's wait
  // even if the transport ignores cancellation or never returns a layout.
  async settle() {
    const until = performance.now() + 1500
    let remaining = 2
    while (this.checking && performance.now() < until && (remaining || this.pending)) {
      await delay(200)
      if (this.checking && remaining && !this.pending && performance.now() < until) {
        remaining--
        void this.refresh()
      }
    }
  }

  async refresh() {
    if (this.pending) return
    this.pending = new AbortController()
    const signal = AbortSignal.any([this.pending.signal, AbortSignal.timeout(3500)])
    try {
      const grant = this.pageMap?.grant
      const source = this.readSource(this.device, !!grant)
      // WDA serializes hierarchy reads with user input and cannot cancel a
      // dispatched read. Do not put speculative work on that transport.
      if (!source?.current() || source.platform === 'ios' || (grant && grant.device !== this.device)) {
        this.cached = undefined
        this.compare()
        return
      }
      if (grant) {
        // A slow read can complete just before the next 500 ms status poll.
        // Skip one idle poll without extending the original 1.2 s expiry.
        const cached = this.cached
        const page = cached?.layout.page
        if (!this.checking && cached && !cached.kept && performance.now() < cached.until &&
            source.connection === grant.connection && source.platform === grant.platform &&
            page?.sample && 'key' in page.sample && page.current()) {
          cached.kept = true
          return
        }
        // A newer foreground check may be observing another app. Never
        // fall back to the previous app's layout while it is in flight.
        this.cached = undefined
      }
      const { data, sample } = grant
        ? await capturePage(grant, source, signal)
        : { data: await source.read(signal), sample: undefined }
      if (signal.aborted || !source.current()) {
        this.cached = undefined
        if (!this.pending.signal.aborted) this.compare()
        return
      }
      const layout = project(this.device, source, data, this.recommend, sample)
      this.compare(layout?.page)
      this.cached = layout && { layout, until: performance.now() + 1200 }
    } catch {
      this.cached = undefined
      if (!this.pending.signal.aborted) this.compare()
    } finally {
      this.pending = undefined
    }
  }

  // Consume at the start of *any* input. A read still running at this point
  // cannot describe that input, even if it resolves before the device replies.
  take() {
    this.cancelComparison()
    this.pending?.abort()
    const cached = this.cached
    this.cached = undefined
    if (cached && performance.now() < cached.until) return cached.layout
  }
}
