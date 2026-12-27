// SPDX-License-Identifier: MIT
import type { PhonePlatform } from '../../common/automation/phone'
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
}

function project(device: string, source: RecordingSource, result: unknown): RecordingLayout | undefined {
  const { platform, width, height, rotation, geometryEpoch } = source
  const layout = phoneLayout(platform, result)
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
  return {
    target(x, y, display) {
      if (!display) return
      try {
        if (!source.current()) return
      } catch {
        return
      }
      // Harmony reports physical touch dimensions. Native mirrors report the
      // painted canvas, which can be downscaled Android video.
      if (platform === 'harmony') {
        if (display.width !== screenWidth || display.height !== screenHeight) return
      } else if (
        display.width !== width ||
        display.height !== height ||
        display.rotation !== rotation ||
        display.geometryEpoch !== geometryEpoch
      )
        return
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

  constructor(private device: string, private readSource: (device: string) => RecordingSource | undefined) {}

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
        return
      }
      const result = await source.read(signal)
      if (signal.aborted || !source.current()) {
        this.cached = undefined
        return
      }
      const layout = project(this.device, source, result)
      this.cached = layout && { layout, until: performance.now() + 1200 }
    } catch {
      this.cached = undefined
    } finally {
      this.pending = undefined
    }
  }

  // Consume at the start of *any* input. A read still running at this point
  // cannot describe that input, even if it resolves before the device replies.
  take() {
    this.pending?.abort()
    const cached = this.cached
    this.cached = undefined
    if (cached && performance.now() < cached.until) return cached.layout
  }
}
