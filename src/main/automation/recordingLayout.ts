// SPDX-License-Identifier: MIT
import type { PhonePlatform } from '../../common/automation/phone'
import type { AssertionSuggestion } from '../../common/automation/desktopWorkflow'
import { setTimeout as delay } from 'node:timers/promises'
import { phoneLayout, recordableTarget, type Bounds } from '../../automation/phoneLayout'
import { androidTouch, compatibleFrame, contains } from '../../automation/phoneHit'

interface Display {
  width: number
  height: number
  rotation?: number
  geometryEpoch?: number
}
export interface RecordingSource extends Display {
  platform: PhonePlatform
  rotation: number
  current(): boolean
  read(signal: AbortSignal): Promise<unknown>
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
  labels: string[]
  titles: string[]
}

// Use the same case-insensitive substring semantics as assert_text. A new
// label alone (e.g. a toast on an unchanged page) is insufficient evidence.
function changedTitle(device: string, before: Page, after: Page) {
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

function project(device: string, source: RecordingSource, result: unknown, recommend: boolean): RecordingLayout | undefined {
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
    page: layout.recordingTitles && {
      current: () => source.current(),
      matches,
      labels: layout.text.map(label => label.normalize('NFKC').toLowerCase()),
      titles: layout.recordingTitles,
    },
    target(x, y, display) {
      if (!display || !matches(display)) return
      try {
        if (!source.current()) return
      } catch {
        return
      }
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
  private cached?: { layout: RecordingLayout; until: number }
  private transition?: { index: number; before: Page; start: number; candidate?: { text: string; at: number } }
  readonly assertions: AssertionSuggestion[] = []

  constructor(private device: string, private readSource: (device: string) => RecordingSource | undefined,
    private recommend = false) {}

  afterAction(index: number, before?: Page) {
    if (this.recommend && before)
      this.transition = { index, before, start: performance.now() }
  }

  stopAssertions() {
    this.recommend = false
    this.cancelComparison()
  }

  cancelComparison() {
    this.transition = undefined
  }

  private compare(after?: Page) {
    const transition = this.transition
    if (!transition) return
    const now = performance.now()
    if (!after || now - transition.start > 3500 || !transition.before.current()) {
      this.transition = undefined
      return
    }
    const text = changedTitle(this.device, transition.before, after)
    if (!text || text !== transition.candidate?.text) {
      transition.candidate = text ? { text, at: now } : undefined
    } else if (now - transition.candidate.at >= 150) {
      // assert_text reads only once. Let the replay wait as long as it took
      // to confirm the new title, even when there is no next recorded action.
      this.assertions.push({ index: transition.index, text, delayMs: Math.ceil(now - transition.start) })
      this.transition = undefined
    }
  }

  get checking() { return !!this.transition }

  // Normal status polls supply both samples. Bound the last action's wait
  // even if the transport ignores cancellation or never returns a layout.
  async settle() {
    const until = performance.now() + 1500
    let remaining = 2
    while (this.transition && performance.now() < until && (remaining || this.pending)) {
      await delay(200)
      if (this.transition && remaining && !this.pending && performance.now() < until) {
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
      const source = this.readSource(this.device)
      // WDA serializes hierarchy reads with user input and cannot cancel a
      // dispatched read. Do not put speculative work on that transport.
      if (!source?.current() || source.platform === 'ios') {
        this.cached = undefined
        this.transition = undefined
        return
      }
      const result = await source.read(signal)
      if (signal.aborted || !source.current()) {
        this.cached = undefined
        if (!this.pending.signal.aborted) this.transition = undefined
        return
      }
      const layout = project(this.device, source, result, this.recommend)
      this.compare(layout?.page)
      this.cached = layout && { layout, until: performance.now() + 1200 }
    } catch {
      this.cached = undefined
      if (!this.pending.signal.aborted) this.transition = undefined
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
