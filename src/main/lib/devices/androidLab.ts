// SPDX-License-Identifier: MIT
import type { Adb } from '@yume-chan/adb'
import type { LabReading, LabRequest, MirrorDraws } from 'common/androidPerformance'
import type { ITarget } from 'common/types'
import { acquireAndroidAdb } from './android'
import { onAndroidDisconnect } from './androidDisconnect'
import { foregroundSampleTarget } from './androidInspection'
import { readProcessSample } from './androidPerformance'
import { AndroidConnectionChanged } from './androidTarget'

interface Column {
  key: string
  attachment: number
  controller: AbortController
  lease?: Awaited<ReturnType<typeof acquireAndroidAdb>>
  unsubscribe?: () => void
  pending?: Promise<LabReading>
  stopping?: Promise<void>
}

function missing(state: 'changed' | 'unavailable'): LabReading {
  return { sample: { state } }
}

// Each monitor owns a share of the transport. It never selects a tools
// workspace, starts a mirror or takes ownership of another monitor's reads.
export class AndroidLab {
  private columns = new Map<string, Column>()

  constructor(
    private current: (key: string) => ITarget | undefined,
    private draws: (key: string, adb: Adb, signal: AbortSignal) => Promise<MirrorDraws | undefined>,
  ) {}

  async request(input: LabRequest): Promise<LabReading> {
    if (typeof input?.id !== 'string' || !/^[\w:./-]{1,128}$/.test(input.id)) return missing('unavailable')
    const { id } = input
    let column = this.columns.get(id)
    if (input.command === 'stop') {
      if (column) await this.stop(id, column)
      return missing('unavailable')
    }
    if (input.command !== 'read' || typeof input.key !== 'string' || !/^android:\S{1,248}$/.test(input.key) || input.key.includes('\0') ||
        !Number.isSafeInteger(input.attachment) || input.attachment < 1) return missing('unavailable')
    const { key, attachment } = input
    if (column && (column.key !== key || column.attachment !== attachment || column.stopping))
      return missing('changed')
    if (!column) {
      if (this.columns.size >= 8) return missing('unavailable')
      column = { key, attachment, controller: new AbortController() }
      this.columns.set(id, column)
    }
    if (!this.matches(column)) {
      await this.stop(id, column)
      return missing('changed')
    }
    const pending = column.pending ??= this.read(id, column)
    const reading = await pending
    if (column.pending === pending) column.pending = undefined
    if (!column.lease || reading.sample.state === 'changed') await this.stop(id, column)
    return reading
  }

  private matches({ key, attachment, controller, lease }: Column) {
    const device = this.current(key)
    return !controller.signal.aborted && device?.platform === 'android' && device.key === key &&
      device.state === 'ready' && !device.ambiguousIdentity && !device.transientIdentity &&
      device.androidAttachment === attachment && (!lease || lease.current())
  }

  private async read(id: string, column: Column): Promise<LabReading> {
    const { key, attachment, controller } = column
    const cycle = new AbortController()
    const signal = AbortSignal.any([controller.signal, cycle.signal, AbortSignal.timeout(12000)])
    let foreground: Pick<LabReading, 'bundle' | 'target'> = {}
    try {
      if (!column.lease) {
        column.lease = await acquireAndroidAdb({ key, androidAttachment: attachment }, signal)
        if (!this.matches(column)) return missing('changed')
        column.unsubscribe = onAndroidDisconnect(column.lease.adb, () => { void this.stop(id, column) })
      }
      const { adb, generation } = column.lease
      foreground = await foregroundSampleTarget(adb, generation, signal)
      const { bundle, target } = foreground
      signal.throwIfAborted()
      if (!this.matches(column)) return missing('changed')
      if (!target) return { bundle, sample: { state: 'unavailable' } }
      const [sample, draws] = await Promise.all([
        readProcessSample(adb, target, signal),
        this.draws(key, adb, signal).catch(() => undefined),
      ])
      signal.throwIfAborted()
      if (!this.matches(column)) return missing('changed')
      return { bundle, target, sample: sample.state === 'ok' ? { ...sample, draws } : sample }
    } catch (error) {
      if (error instanceof AndroidConnectionChanged || !this.matches(column)) return missing('changed')
      return { ...foreground, sample: { state: 'unavailable' } }
    } finally {
      // A failed process read must also retire its outstanding draw request.
      cycle.abort()
    }
  }

  private stop(id: string, column: Column) {
    return column.stopping ??= this.release(id, column)
  }

  private async release(id: string, column: Column) {
    column.controller.abort()
    // An acquisition can complete after cancellation. Keep its slot until
    // the late lease has been returned, even if close and stop overlap.
    await column.pending
    column.unsubscribe?.()
    try { await column.lease?.release() }
    catch { console.warn('Android monitor connection cleanup unconfirmed') }
    finally { this.columns.delete(id) }
  }

  async close() {
    await Promise.all(Array.from(this.columns, ([id, column]) => this.stop(id, column)))
  }
}
