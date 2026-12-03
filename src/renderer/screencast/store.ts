// SPDX-License-Identifier: MIT
import { makeAutoObservable, observable, runInAction } from 'mobx'
import type { MirrorTarget } from 'common/types'
import { AutomationFrameSource } from '../lib/AutomationFrameSource'
import ScreencastClient from './lib/ScreencastClient'

export interface CaptureSession {
  target: MirrorTarget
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
  scale = 1
  alwaysOnTop = false

  constructor() {
    makeAutoObservable(this, { session: observable.ref })
  }

  async open(signal: AbortSignal) {
    this.failed = false
    try {
      const [pin, scale, target] = await Promise.all([
        main.getScreencastStore('alwaysOnTop'),
        main.getScreencastStore('scale'),
        main.getScreencastTarget(),
      ])
      if (signal.aborted) return
      if (!target) {
        await main.closeScreencast()
        return
      }
      if (pin) await main.setScreencastAlwaysOnTop(true)
      if (signal.aborted) return

      let client: ScreencastClient
      const frames = new AutomationFrameSource(main, () => client?.canvas ?? null)
      try {
        runInAction(() => {
          this.scale = quality(scale)
          this.alwaysOnTop = Boolean(pin)
          client = new ScreencastClient(target.key, frames)
          this.session = { target, client }
        })
      } catch (error) {
        frames.dispose()
        throw error
      }
      signal.addEventListener('abort', () => {
        client.destroy()
        runInAction(() => { this.session = null })
      }, { once: true })
    } catch (error) {
      if (signal.aborted) return
      console.error(error)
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
