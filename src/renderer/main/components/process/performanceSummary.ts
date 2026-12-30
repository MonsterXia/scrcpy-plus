// SPDX-License-Identifier: MIT
import type { Point } from './performanceHistory'
import type { Metric } from './performanceTrend'

export interface Distribution {
  n: number
  min?: number
  median?: number
  p95?: number
  peak?: number
  mean?: number
  firstHalf?: number
  secondHalf?: number
}

interface Selection {
  id: string
  version: string
  model: string
  scenario: string
  bundle: string
  process: string
}

export interface Summary extends Selection {
  platform: 'android'
  method: 'android-v1'
  count: number
  duration: number
  metrics: Record<Metric, Distribution>
}

interface Comparison {
  reason?: 'platform' | 'app' | 'method' | 'model' | 'scenario' | 'interval' | 'samples' | 'version'
  delta?: number
  percent?: number
}

function reading(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= Number.MAX_SAFE_INTEGER
}

// Running means stay within the range even for many identical decimal values.
function average(values: number[]) {
  return values.reduce((mean, value, i) => mean + (value - mean) / (i + 1), 0)
}

function distribution(samples: Point[], metric: Metric): Distribution {
  const values: number[] = []
  let complete = true
  for (const [i, point] of samples.entries()) {
    if (i) {
      const elapsed = point.time - samples[i - 1].time
      if (point.state !== 'ok' || elapsed <= 0 || elapsed > 5000) complete = false
    }
    if (i === 0 && point.state === 'baseline' && metric !== 'memory') continue
    const value = point[metric]
    if (reading(value) && (point.state === 'ok' || point.state === 'baseline' || point.state === 'gap'))
      values.push(value)
    else complete = false
  }
  const n = values.length
  if (!n) return { n }
  const sorted = [...values].sort((a, b) => a - b)
  const split = Math.ceil(n / 2)
  const result: Distribution = {
    n, min: sorted[0], peak: sorted[n - 1], mean: average(values),
    median: (sorted[split - 1] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(0.95 * n) - 1],
  }
  // A partial distribution is still useful, but never project a trend across holes.
  if (complete && n >= 2) {
    result.firstHalf = average(values.slice(0, split))
    result.secondHalf = average(values.slice(split))
  }
  return result
}

export function summarize(input: Selection, points: Point[]): Summary {
  const samples = [...points].reverse()
  // Pausing to save a selection should not add a sample or extend its duration.
  while (samples.at(-1)?.state === 'paused') samples.pop()
  while (samples[0]?.state === 'paused') samples.shift()
  const duration = samples.length ? Math.max(0, samples[samples.length - 1].time - samples[0].time) : 0
  return {
    id: input.id.trim(), version: input.version.trim(), scenario: input.scenario.trim(),
    model: input.model.trim(), bundle: input.bundle.trim(), process: input.process.trim(),
    platform: 'android', method: 'android-v1', count: samples.length, duration,
    metrics: {
      cpu: distribution(samples, 'cpu'),
      memory: distribution(samples, 'memory'),
      fps: distribution(samples, 'fps'),
    },
  }
}

export function compare(a: Summary, b: Summary, metric: Metric): Comparison {
  if (a.platform !== b.platform) return { reason: 'platform' }
  if (a.bundle !== b.bundle || a.process !== b.process) return { reason: 'app' }
  if (a.version === b.version) return { reason: 'version' }
  if (a.method !== b.method) return { reason: 'method' }
  if (a.model !== b.model) return { reason: 'model' }
  if (a.scenario !== b.scenario) return { reason: 'scenario' }
  if (a.count !== b.count || Math.abs(a.duration - b.duration) > Math.min(a.duration, b.duration) * 0.1)
    return { reason: 'interval' }
  const left = a.metrics[metric], right = b.metrics[metric]
  if (left.n !== right.n || left.n < 2 || !a.duration || !b.duration ||
    left.firstHalf === undefined || right.firstHalf === undefined ||
    left.secondHalf === undefined || right.secondHalf === undefined ||
    left.mean === undefined || right.mean === undefined) return { reason: 'samples' }
  const delta = right.mean - left.mean
  if (!left.mean) return { delta }
  const percent = delta / left.mean * 100
  return Number.isFinite(percent) ? { delta, percent } : { reason: 'samples' }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function label(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= limit && value === value.trim()
}

function readDistribution(value: unknown, count: number, metric: Metric): Distribution | undefined {
  if (!record(value)) return
  const { n, min, median, p95, peak, mean, firstHalf, secondHalf } = value
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > count) return
  if (!n) return [min, median, p95, peak, mean, firstHalf, secondHalf].every(v => v === undefined) ? { n } : undefined
  if (!reading(min) || !reading(median) || !reading(p95) || !reading(peak) || !reading(mean) ||
    min > median || median > p95 || p95 > peak || mean < min || mean > peak || (n === 1 && min !== peak)) return
  const result = { n, min, median, p95, peak, mean }
  if (firstHalf === undefined && secondHalf === undefined) return result
  if (n < 2 || n < count - (metric === 'memory' ? 0 : 1) ||
    !reading(firstHalf) || !reading(secondHalf) || firstHalf < min || firstHalf > peak ||
    secondHalf < min || secondHalf > peak) return
  // The whole and half means accumulate the same samples in different orders.
  const combined = (firstHalf * Math.ceil(n / 2) + secondHalf * Math.floor(n / 2)) / n
  if (Math.abs(combined - mean) > Number.EPSILON * n * Math.max(1, peak) * 4) return
  return { ...result, firstHalf, secondHalf }
}

// A partial restore would understate the saved count and allow later edits
// to overwrite rejected records. Use the same policy in both entry points.
export function checkedSummaries(raw: unknown) {
  const loaded = readSummaries(raw)
  return raw === undefined || (Array.isArray(raw) && loaded.length === raw.length) ? loaded : undefined
}

export function readSummaries(raw: unknown): Summary[] {
  const result: Summary[] = []
  if (!Array.isArray(raw)) return result
  for (const item of raw) {
    if (!record(item)) continue
    const { id, version, model, scenario, bundle, process, platform, method, count, duration, metrics } = item
    if (!label(id, 128) || !label(version, 80) || !label(model, 80) || !label(scenario, 80) ||
      !label(bundle, 512) || !label(process, 512) || platform !== 'android' || method !== 'android-v1' ||
      !reading(count) || !Number.isInteger(count) || count < 1 || count > 120 ||
      !reading(duration) || !Number.isInteger(duration) || (count === 1 && duration !== 0) ||
      !record(metrics) || result.some(saved => saved.id === id)) continue
    const cpu = readDistribution(metrics.cpu, count, 'cpu')
    const memory = readDistribution(metrics.memory, count, 'memory')
    const fps = readDistribution(metrics.fps, count, 'fps')
    if (!cpu || !memory || !fps) continue
    result.push({ id, version, model, scenario, bundle, process, platform, method, count, duration,
      metrics: { cpu, memory, fps } })
    if (result.length === 20) break
  }
  return result
}
