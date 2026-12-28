// SPDX-License-Identifier: MIT
import { columnHeight, columnWidth, frameInterval, type VideoColumn, type VideoRequest, type IpcMergedVideo } from '../../common/mergedVideo'
import { SilentWebm, webmDuration } from '../../common/silentWebm'
import { MergedVideoFile } from '../lib/mergedVideoFile'
import { AutomationFault } from '../../common/automation/protocol'

interface Source {
  current(): boolean
  read(signal: AbortSignal): Promise<Uint8Array | null>
  indicate(enabled: boolean): void
}
interface Options {
  choose(): Promise<string | undefined>
  pin(column: VideoColumn): Source | undefined
}
interface Recording {
  token: string
  sources: (Source | undefined)[]
  controller: AbortController
  opening?: Promise<MergedVideoFile>
  cleanup?: Promise<void>
  file?: MergedVideoFile
  mux: SilentWebm
  busy: boolean
  duration: number
}

export class MergedVideo {
  private active?: Recording
  constructor(private options: Options) {}

  private retire(job: Recording, index: number) {
    const source = job.sources[index]
    job.sources[index] = undefined
    if (job.file) {
      try { source?.indicate(false) } catch { /* The document closed. */ }
    }
  }

  private end(job: Recording) {
    job.controller.abort()
    job.sources.forEach((_, i) => this.retire(job, i))
    if (this.active === job) this.active = undefined
  }

  // Do not wait for a native dialog on quit. Once opening has begun,
  // every caller must wait for the same late handle and its cleanup.
  private cancel(job: Recording) {
    job.controller.abort()
    job.cleanup ??= (async () => {
      try {
        const file = await job.opening
        await file?.cancel()
      } finally { this.end(job) }
    })()
    return job.cleanup
  }

  async reset() {
    const job = this.active
    if (job) await this.cancel(job)
  }

  async hide(finish: () => void) {
    const job = this.active
    if (!job) return
    if (job.file) finish()
    else await this.cancel(job)
  }

  private async start(token: string, columns: VideoColumn[]) {
    if (this.active || !Array.isArray(columns) || columns.length < 2 || columns.length > 3 ||
      columns.some(c => !c || typeof c.key !== 'string' || !c.key || typeof c.id !== 'string' || !c.id) ||
      new Set(columns.map(c => c.key)).size !== columns.length || new Set(columns.map(c => c.id)).size !== columns.length)
      throw Error('Invalid video selection')
    const sources = columns.map(column => {
      const source = this.options.pin(column)
      if (!source?.current()) throw Error('Column unavailable')
      return source
    })
    const job: Recording = {
      token, sources, controller: new AbortController(), busy: true, duration: 0,
      mux: new SilentWebm(columns.length * columnWidth, columnHeight),
    }
    this.active = job
    try {
      const destination = await this.options.choose()
      if (!destination || job.controller.signal.aborted) {
        await this.cancel(job)
        return { cancelled: true as const }
      }
      job.opening = MergedVideoFile.open(destination)
      const file = await job.opening
      if (job.controller.signal.aborted) {
        await this.cancel(job)
        return { cancelled: true as const }
      }
      if (!sources.every(s => s.current())) throw Error('Selection changed')
      job.file = file
      for (const source of sources) source.indicate(true)
      job.busy = false
      return {}
    } catch (error) {
      await this.cancel(job)
      throw error
    }
  }

  private async read(job: Recording) {
    const frames = await Promise.all(job.sources.map(async (source, i) => {
      if (!source) return null
      if (source.current()) {
        try {
          const pixels = await source.read(job.controller.signal)
          if (!job.controller.signal.aborted && source.current()) return pixels
        } catch (error) {
          // Do not keep queuing IPC to a hung renderer. A transient canvas
          // reset can resume on the same connection after a rotation.
          if (source.current() && error instanceof AutomationFault && error.code === 'UNAVAILABLE') return null
        }
      }
      this.retire(job, i)
      return null
    }))
    return job.sources.some(Boolean) ? { frames } : { ended: true as const }
  }

  async handle(request: VideoRequest): ReturnType<IpcMergedVideo> {
    if (!request || typeof request.token !== 'string' || !request.token || request.token.length > 64)
      throw Error('Invalid recording request')
    if (request.command === 'start') return this.start(request.token, request.columns)
    const job = this.active
    if (!job || job.token !== request.token) throw Error('Recording expired')
    if (request.command === 'cancel') {
      await this.reset()
      return { cancelled: true }
    }
    if (!job.file || job.busy || job.controller.signal.aborted) throw Error('Recording busy')
    job.busy = true
    try {
      if (request.command === 'read') return await this.read(job)
      if (request.command === 'write') {
        const { vp8, timestamp, keyFrame } = request
        if (!(vp8 instanceof Uint8Array) || typeof keyFrame !== 'boolean') throw Error('Invalid packet')
        await job.file.append(job.mux.frame(vp8, timestamp, keyFrame))
        job.duration = timestamp + frameInterval
      } else if (request.command === 'finish') {
        if (!job.duration || !Number.isSafeInteger(request.elapsed) || request.elapsed < 0)
          throw Error('Invalid recording duration')
        await job.file.finish(webmDuration(Math.max(job.duration, request.elapsed)))
        this.end(job)
      } else throw Error('Unknown recording operation')
      return {}
    } catch (error) {
      await this.cancel(job)
      throw error
    } finally {
      job.busy = false
    }
  }
}
