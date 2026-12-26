// SPDX-License-Identifier: MIT
import type { PhonePlatform } from '../../common/automation/mcp'
import { orientationOf } from '../../common/automation/recording'
import { phoneLayout, recordableTarget, type Bounds } from '../../mcp/phoneLayout'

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
    layout.truncated ||
    (platform === 'android' && (layout.rotation === undefined || layout.rotation * 90 !== rotation)) ||
    orientationOf(width, height) !== orientationOf(layout.width, layout.height) ||
    Math.abs(width / layout.width / (height / layout.height) - 1) > 0.025
  )
    return
  const regions: Region[] = layout.controls.map((node, index) => ({
    bounds: node.bounds!,
    target: recordableTarget(layout, index, device),
  }))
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
      if (platform === 'android') {
        // Match the pixel sent to scrcpy, including clipping at the last pixel.
        x = Math.min(width - 1, Math.round(x * width)) / width
        y = Math.min(height - 1, Math.round(y * height)) / height
      }
      const px = Math.min(screenWidth - 1, x * screenWidth)
      const py = Math.min(screenHeight - 1, y * screenHeight)
      const hits = regions.filter(({ bounds: [l, t, r, b] }) => px >= l && px < r && py >= t && py < b)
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
