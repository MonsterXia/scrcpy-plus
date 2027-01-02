// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { cameraBytes, cameraFps, type CameraError, type CameraRequest, type CameraStatus } from '../../common/virtualCamera'

interface Source {
  current(): boolean
  read(signal: AbortSignal): Promise<Uint8Array | null>
  indicate(active: boolean): void
}
export interface CameraOutput {
  write(rgba: Uint8Array): Promise<void>
  close(): Promise<void>
}
interface Options {
  availability(): 'idle' | 'missing' | 'unsupported'
  pin(choice: { key: string; id: string }): Source | undefined
  open(signal: AbortSignal, onError: (reason: CameraError) => void): Promise<CameraOutput>
  publish(status: CameraStatus): void
}
interface Job {
  source: Source
  controller: AbortController
  opening: Promise<CameraOutput>
  closing?: Promise<void>
}

function failure(error: unknown): CameraError {
  const message = error instanceof Error ? error.message : undefined
  return message === 'denied' || message === 'busy' || message === 'missing' || message === 'unsupported'
    ? message : 'failed'
}

export class VirtualCamera {
  private job?: Job
  private status: CameraStatus = { state: 'idle' }
  constructor(private options: Options) {}

  private update(status: CameraStatus) {
    this.status = status
    this.options.publish(status)
    return status
  }

  async handle(request: CameraRequest): Promise<CameraStatus> {
    if (request?.command === 'status') return this.job ? this.status : { state: this.options.availability() }
    if (request?.command === 'stop') {
      await this.stop()
      return this.status
    }
    if (request?.command !== 'start' || typeof request.key !== 'string' || !request.key ||
        typeof request.id !== 'string' || !request.id) throw Error('Invalid camera request')
    // A second start can never replace the selected source, even during teardown.
    if (this.job) return this.status
    const state = this.options.availability()
    if (state !== 'idle') return this.update({ state })
    const { key, id } = request
    const source = this.options.pin({ key, id })
    if (!source?.current()) return this.update({ state: 'disconnected' })

    const controller = new AbortController()
    const job: Job = {
      source, controller,
      opening: Promise.resolve().then(() => this.options.open(controller.signal, reason => {
        if (this.job === job) void this.stop(reason)
      })),
    }
    this.job = job
    this.update({ state: 'starting', key, id })
    try {
      const output = await job.opening
      if (controller.signal.aborted) return this.status
      if (!source.current()) await this.stop('disconnected')
      else {
        source.indicate(true)
        await this.pump(job, output, { key, id })
      }
    } catch (error) {
      if (this.job === job) await this.stop(failure(error))
    }
    return this.status
  }

  // One request and one acknowledged native write at a time. During a decoder
  // reset the connection may survive; send black until a new canvas is painted.
  private async pump(job: Job, output: CameraOutput, choice: { key: string; id: string }) {
    const { source, controller: { signal } } = job
    let missingSince: number | undefined
    const sample = async (): Promise<void> => {
      if (signal.aborted) return
      const start = performance.now()
      if (!source.current()) return this.stop('disconnected')
      const rgba = await source.read(signal).catch(() => null)
      if (signal.aborted) return
      if (!source.current()) return this.stop('disconnected')
      if (rgba && rgba.byteLength !== cameraBytes) return this.stop('failed')
      if (!rgba) {
        missingSince ??= start
        if (performance.now() - missingSince > 1500) return this.stop('disconnected')
      } else missingSince = undefined
      await output.write(rgba ?? new Uint8Array(cameraBytes))
      if (signal.aborted) return
      if (!source.current()) return this.stop('disconnected')
      if (rgba && this.status.state === 'starting') this.update({ state: 'active', ...choice })
      const wait = Math.max(1, 1000 / cameraFps - (performance.now() - start))
      void delay(wait, undefined, { signal }).then(sample).catch(error => {
        if (!signal.aborted) void this.stop(failure(error))
      })
    }
    await sample()
  }

  async stop(reason: CameraStatus['state'] = 'idle'): Promise<void> {
    const job = this.job
    if (!job) return
    if (job.closing) return job.closing
    job.closing = Promise.resolve().then(async () => {
      const output = await job.opening.catch(error => {
        // The helper may already have opened a stream before signalling readiness.
        if (error !== job.controller.signal.reason) reason = failure(error)
      })
      try { await output?.close() }
      catch { reason = 'failed' }
      try { job.source.indicate(false) } catch { /* document closed */ }
      this.job = undefined
      this.update({ state: reason })
    })
    job.controller.abort()
    this.update({ ...this.status, state: 'stopping' })
    return job.closing
  }
}
