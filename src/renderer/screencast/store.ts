// SPDX-License-Identifier: MIT
import { makeAutoObservable, observable, runInAction } from 'mobx'
import type { MirrorPreferenceStatus, ScreencastState, ScreencastTarget } from 'common/types'
import { AutomationFrameSource } from '../lib/AutomationFrameSource'
import ScreencastClient, { type CaptureState } from './lib/ScreencastClient'

export interface CaptureSession {
  target: ScreencastTarget
  client: ScreencastClient
}

// The old driver rounded the reciprocal to an integer divisor.
function quality(saved: unknown): 1 | 0.5 {
  if (typeof saved !== 'number' || saved < 0.5 || saved > 1) return 1
  return Math.round(1 / saved) === 2 ? 0.5 : 1
}

class MirrorPage {
  session: CaptureSession | null = null
  failed = false
  disconnected = false
  scale = 1
  savingScale = false
  scaleStatus: MirrorPreferenceStatus = 'saved'
  captureState: CaptureState = 'loading'

  get captureFailed() { return this.captureState === 'failed' }

  constructor() {
    makeAutoObservable(this, { session: observable.ref })
  }

  async open(signal: AbortSignal) {
    this.failed = false
    this.disconnected = false
    this.savingScale = false
    this.scaleStatus = 'saved'
    this.captureState = 'loading'
    let documentGeneration: number | undefined
    let reported: ScreencastState | undefined
    const report = (state: ScreencastState) => {
      if (documentGeneration !== undefined && state !== reported && !signal.aborted) {
        reported = state
        void main.reportScreencastState(documentGeneration, state).catch(() => {})
      }
    }
    try {
      const target = await main.getScreencastTarget()
      if (signal.aborted) return
      if (!target) {
        await main.closeScreencast()
        return
      }
      if (target.state === 'offline') {
        runInAction(() => { this.disconnected = true })
        return
      }
      documentGeneration = target.documentGeneration
      report('starting')
      const { scale, status } = await main.harmonyQuality(documentGeneration)
      if (signal.aborted) return

      let client: ScreencastClient
      const frames = new AutomationFrameSource(main, () => client?.canvas ?? null)
      try {
        client = runInAction(() => {
          this.scale = quality(scale)
          this.scaleStatus = status
          const capture = new ScreencastClient(target.key, frames)
          this.session = { target, client: capture }
          return capture
        })
      } catch (error) {
        frames.dispose()
        throw error
      }
      const stopReporting = client.subscribeState(state => {
        runInAction(() => { this.captureState = state })
        report(state === 'ready' ? 'running' : state === 'failed' ? 'error' : 'starting')
      })
      signal.addEventListener('abort', () => {
        stopReporting()
        client.destroy()
        runInAction(() => { this.session = null })
      }, { once: true })
    } catch (error) {
      if (signal.aborted) return
      console.error(error)
      report('error')
      runInAction(() => { this.failed = true })
    }
  }

  async setScale(value: number | null) {
    const session = this.session
    const next = value === null ? null : quality(value)
    if (!session || this.savingScale || this.scale === next) return
    this.savingScale = true
    try {
      const { scale, status } = await main.harmonyQuality(session.target.documentGeneration, next)
      runInAction(() => {
        if (this.session !== session) return
        this.scaleStatus = status
        const resolved = quality(scale)
        if (status === 'failed' || (resolved === this.scale && !this.captureFailed)) return
        this.scale = resolved
        void session.client.start()
      })
    } catch {
      runInAction(() => {
        if (this.session === session) this.scaleStatus = 'failed'
      })
    } finally {
      runInAction(() => {
        if (this.session === session) this.savingScale = false
      })
    }
  }
}

export default new MirrorPage()
