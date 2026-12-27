// SPDX-License-Identifier: MIT
import { makeAutoObservable, observable, runInAction } from 'mobx'
import type { ScreencastState, ScreencastTarget } from 'common/types'
import { AutomationFrameSource } from '../lib/AutomationFrameSource'
import ScreencastClient from './lib/ScreencastClient'

export interface CaptureSession {
  target: ScreencastTarget
  client: ScreencastClient
}

// The old driver rounded the reciprocal to an integer divisor.
function quality(saved: unknown): number {
  if (typeof saved !== 'number' || saved < 0.5 || saved > 1) return 1
  return Math.round(1 / saved) === 2 ? 0.5 : 1
}

class MirrorPage {
  session: CaptureSession | null = null
  failed = false
  disconnected = false
  scale = 1
  alwaysOnTop = false

  constructor() {
    makeAutoObservable(this, { session: observable.ref })
  }

  async open(signal: AbortSignal) {
    this.failed = false
    this.disconnected = false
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
      const [pin, scale] = await Promise.all([
        main.getScreencastStore('alwaysOnTop'),
        main.getScreencastStore('scale'),
      ])
      if (signal.aborted) return
      if (pin) await main.setScreencastAlwaysOnTop(true)
      if (signal.aborted) return

      let client: ScreencastClient
      const frames = new AutomationFrameSource(main, () => client?.canvas ?? null)
      try {
        client = runInAction(() => {
          this.scale = quality(scale)
          this.alwaysOnTop = Boolean(pin)
          const capture = new ScreencastClient(target.key, frames)
          this.session = { target, client: capture }
          return capture
        })
      } catch (error) {
        frames.dispose()
        throw error
      }
      const stopReporting = client.subscribeState(state => {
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

  setScale(value: number) {
    const scale = quality(value)
    if (!this.session || this.scale === scale) return
    this.scale = scale
    void this.session.client.start()
    void main.setScreencastStore('scale', scale)
  }

  setAlwaysOnTop(pinned: boolean) {
    if (!this.session) return
    this.alwaysOnTop = pinned
    void main.setScreencastStore('alwaysOnTop', pinned)
    void main.setScreencastAlwaysOnTop(pinned)
  }
}

export default new MirrorPage()
