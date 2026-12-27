// SPDX-License-Identifier: MIT
import { open, type FileHandle } from 'node:fs/promises'
import type { DeviceSoundPacket } from 'common/androidAudio'
import { RecordingSound } from './recordingSound'
import type { RecordingAudio, RecordingEnd, RecordingStatus } from 'common/androidRecording'
import { blockDuration, durationElement, videoCluster, videoHeader } from './androidMatroska'
import { h264Units, type NativeFrame } from './media'

const maxPending = 32 * 1024 * 1024
type Sink = Pick<FileHandle, 'writeFile' | 'write' | 'sync' | 'truncate' | 'close'>
type Publish = (status: RecordingStatus) => void

// Each Take belongs to exactly one capture. Disk latency must never hold up
// video delivery or let an unbounded number of compressed frames accumulate.
class Take {
  private file?: Sink
  private committed = 0
  private lastVideoEnd = 0
  private sound?: RecordingSound
  private audio?: RecordingAudio
  private startedAt?: number
  private queued = 0
  private bytes = 0
  private tail = Promise.resolve()
  private finishing?: Promise<void>
  private failure?: RecordingEnd
  private origin?: number
  private started?: number
  private last = 0
  private audioEnd = 0
  private videoEnd = 0
  private duration = 0
  private durationOffset = 0
  private timeout = setTimeout(() => void this.stop('invalid'), 15000)

  constructor(private path: string, private publish: Publish, private create: (path: string) => Promise<Sink>,
    private now: () => number, private source?: AbortSignal) {
    if (!source) return
    if (source.aborted) {
      this.audio = 'lost'
      return
    }
    this.audio = 'device'
    this.sound = new RecordingSound((chunk, end) => this.enqueue(chunk, end, true))
    source.addEventListener('abort', this.interrupt, { once: true })
  }

  private interrupt = () => {
    this.audio = 'lost'
    this.sound = undefined
    this.report()
  }

  report() {
    const audio = this.audio ? { audio: this.audio } : {}
    this.publish(this.startedAt === undefined ? { phase: 'waiting', ...audio } :
      { phase: 'recording', started: this.startedAt, ...audio })
  }

  samples(packet: DeviceSoundPacket) {
    if (!this.sound || this.finishing) return
    try { this.sound.push(packet, this.started === undefined ? 0 : this.now() - this.started) }
    catch { this.interrupt() }
  }

  push(frame: NativeFrame, config?: Uint8Array) {
    if (this.finishing || frame.config) return
    try {
      if (frame.data.length > 8 * 1024 * 1024 || !Number.isSafeInteger(frame.timestamp) || frame.timestamp < 0)
        throw Error('Invalid video packet')
      const units = frame.h264?.units ?? h264Units(frame.data)
      let header: Buffer | undefined
      if (this.origin === undefined) {
        if (!units.some(unit => unit.type === 5)) return
        const init = videoHeader(frame.width!, frame.height!, config ?? frame.data, !!this.sound)
        header = init.bytes
        this.durationOffset = init.durationOffset
        this.origin = frame.timestamp
        this.started = this.now()
        clearTimeout(this.timeout)
        this.startedAt = Date.now()
        this.report()
      }
      const ms = Math.round((frame.timestamp - this.origin) / 1000)
      if (ms < this.last) throw Error('Video clock reset')
      const cluster = videoCluster(ms, units, this.last)
      const duration = ms + Math.max(1, Math.min(1000, ms - this.last))
      this.last = ms
      this.enqueue(header ? Buffer.concat([header, cluster]) : cluster, duration)
      if (header && this.sound) {
        try { this.sound.begin(this.origin) }
        catch { this.interrupt() }
      }
    } catch { void this.stop('invalid') }
  }

  private enqueue(chunk: Buffer, duration: number, audio = false) {
    if (this.finishing) return
    if (this.queued >= 256 || this.bytes + chunk.length > maxPending) {
      void this.stop('write')
      return
    }
    this.queued++
    this.bytes += chunk.length
    this.tail = this.tail.then(async () => {
      if (this.failure) return
      this.file ??= await this.create(this.path)
      await this.file.writeFile(chunk)
      this.committed += chunk.length
      if (audio) this.audioEnd = duration
      else {
        this.lastVideoEnd = this.committed
        this.videoEnd = duration
      }
      this.duration = Math.max(this.audioEnd, this.videoEnd)
    }).catch(error => {
      this.failure = error.code === 'EEXIST' ? 'exists' : 'write'
      void this.stop(this.failure)
    }).finally(() => {
      this.queued--
      this.bytes -= chunk.length
    })
  }

  stop(reason: RecordingEnd) {
    if (!this.finishing) {
      clearTimeout(this.timeout)
      this.source?.removeEventListener('abort', this.interrupt)
      if (this.sound && !this.sound.audible) this.audio = 'silent'
      this.sound = undefined
      this.publish({ phase: 'saving' })
      this.finishing = this.finish(reason)
    }
    return this.finishing
  }

  private async finish(reason: RecordingEnd) {
    // Snapshot before draining the disk queue so slow I/O never extends the movie.
    const elapsed = this.started === undefined ? 0 : Math.round(this.now() - this.started)
    await this.tail
    if (this.file) {
      try {
        if (this.failure) await this.file.truncate(this.committed)
        if (this.committed) {
          if (!this.failure && reason !== 'write' && reason !== 'invalid') {
            this.duration = Math.max(this.duration, elapsed)
            const tail = blockDuration(this.duration - this.last)
            const result = await this.file.write(tail, 0, tail.length, this.lastVideoEnd - tail.length)
            if (result.bytesWritten !== tail.length) throw Error('Incomplete final block')
          }
          const duration = durationElement(this.duration)
          const { bytesWritten } = await this.file.write(duration, 0, duration.length, this.durationOffset)
          if (bytesWritten !== duration.length) throw Error('Incomplete duration')
          await this.file.sync()
        }
      } catch { this.failure = 'write' }
      try { await this.file.close() } catch { this.failure = 'write' }
    }
    this.publish({ phase: 'finished', reason: this.failure ?? reason,
      // A failed write may have dropped the very first audible packet.
      ...(this.audio && !this.failure && reason !== 'write' ? { audio: this.audio } : {}),
      file: this.committed ? this.path : undefined, duration: this.duration })
  }
}

export class AndroidRecording {
  private choosing?: symbol
  private take?: Take
  private config?: Uint8Array
  private epoch?: number
  constructor(private publish: Publish, private create: (path: string) => Promise<Sink> = path => open(path, 'wx', 0o600),
    private now: () => number = () => performance.now()) {}

  async start(choose: () => Promise<string | undefined>, source?: AbortSignal) {
    if (this.choosing || this.take) throw Error('Recording busy')
    const token = this.choosing = Symbol()
    this.publish({ phase: 'choosing' })
    try {
      const path = await choose()
      if (token !== this.choosing) return
      if (!path) return this.publish({ phase: 'idle' })
      this.take = new Take(path, status => {
        if (status.phase === 'finished') this.take = undefined
        this.publish(status)
      }, this.create, this.now, source)
      this.take.report()
    } catch {
      if (this.choosing === token) this.publish({ phase: 'finished', reason: 'write', duration: 0 })
    } finally {
      if (this.choosing === token) this.choosing = undefined
    }
  }

  audio(packet: DeviceSoundPacket) {
    this.take?.samples(packet)
  }

  frame(frame: NativeFrame) {
    if (frame.geometryEpoch !== this.epoch) {
      if (this.epoch !== undefined) void this.stop('changed')
      this.epoch = frame.geometryEpoch
      this.config = undefined
    }
    if (frame.config || frame.h264?.changed) {
      const configuration = frame.h264?.configuration ?? (frame.config ? frame.data : undefined)
      if (configuration && configuration.length <= 256 * 1024) this.config = configuration.slice()
    }
    this.take?.push(frame, this.config)
  }

  stop(reason: RecordingEnd) {
    if (this.choosing) {
      this.choosing = undefined
      this.publish({ phase: 'idle' })
    }
    return this.take?.stop(reason) ?? Promise.resolve()
  }
}
