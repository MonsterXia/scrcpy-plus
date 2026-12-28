// SPDX-License-Identifier: MIT
import type { AndroidProcessSample } from 'common/androidPerformance'
import { frameWindow, type FrameWindow } from './frameWindow'

type Counters = Extract<AndroidProcessSample, { state: 'ok' }>
export interface Point {
  time: number
  state: AndroidProcessSample['state'] | 'paused' | 'gap' | 'baseline' | 'denied'
  cpu?: number
  memory?: number
  fps?: number
  network?: 'baseline' | 'denied' | 'unavailable' | 'interval' | 'reset' | 'ok'
  rx?: number
  tx?: number
  rxRate?: number
  txRate?: number
  frames?: FrameWindow
}

function addNetwork(point: Point, sample: Counters, last: Counters | undefined, delayed: boolean) {
  const now = sample.network, before = last?.network
  if (!now) return
  if (now.state !== 'ok') point.network = now.state
  else if (delayed || sample.uptime === undefined) point.network = 'interval'
  else if (before?.state !== 'ok' || before.uid !== now.uid || last?.uptime === undefined) point.network = 'baseline'
  else {
    const seconds = sample.uptime - last.uptime
    if (!(seconds > 0 && seconds <= 5)) point.network = 'interval'
    else if (now.rx < before.rx || now.tx < before.tx) point.network = 'reset'
    else {
      point.network = 'ok'
      point.rx = now.rx - before.rx
      point.tx = now.tx - before.tx
      point.rxRate = point.rx / seconds
      point.txRate = point.tx / seconds
    }
  }
}

export class PerformanceHistory {
  private start?: string
  private previous?: Counters
  points: Point[] = []

  append(time: number, sample: AndroidProcessSample | { state: 'paused' }) {
    const last = this.previous
    this.previous = undefined
    const point: Point = { time, state: sample.state }
    const previousTime = this.points[0]?.time
    const delayed = previousTime !== undefined && (time <= previousTime || time - previousTime > 5000)
    if (sample.state === 'ok') {
      this.start ??= sample.start
      if (this.start !== sample.start) {
        point.state = 'changed'
      } else {
        if (sample.frames) point.frames = frameWindow(last?.frames, sample.frames, delayed)
        addNetwork(point, sample, last, delayed)
        if (sample.rss !== undefined) point.memory = sample.rss / 1024
        if (last && !delayed) {
          const seconds = sample.uptime !== undefined && last.uptime !== undefined ? sample.uptime - last.uptime : 0
          if (sample.hz && sample.hz === last.hz && sample.ticks >= last.ticks && seconds > 0 && seconds <= 5)
            point.cpu = 100 * (sample.ticks - last.ticks) / sample.hz / seconds
          const a = last.draws, b = sample.draws
          if (a && b && b.stream === a.stream && b.at > a.at && b.at - a.at <= 5000 && b.count >= a.count)
            point.fps = 1000 * (b.count - a.count) / (b.at - a.at)
        } else point.state = delayed ? 'gap' : 'baseline'
        this.previous = sample
      }
    }
    this.points = [point, ...this.points.slice(0, 119)]
    return point.state === 'changed' || point.state === 'gone'
  }
}
