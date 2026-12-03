// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.30.0
 */
import Class = require('./Class')
import Promise = require('./Promise')
import defaults = require('./defaults')
import delay = require('./delay')
import each = require('./each')
import perfNow = require('./perfNow')
import table = require('./table')
import type types = require('./types')

declare namespace Benchmark {
  interface IOptions {
    minTime?: number
    maxTime?: number
    minSamples?: number
    delay?: number
    name?: string
  }
  interface IResult {
    name: string
    mean: number
    variance: number
    deviation: number
    sem: number
    moe: number
    rme: number
    hz: number
    sample: number[]
  }
}

interface Benchmark {
  run(): Promise<Benchmark.IResult>
}

interface Runner extends Benchmark {
  _fn: types.AnyFn
  _options: Required<Benchmark.IOptions>
  _pendingPromise?: Promise<Benchmark.IResult>
}

const defaultOptions = { minTime: 50, maxTime: 5000, minSamples: 5, delay: 5, name: '' }

// Two-sided 95% Student's t critical values for 1 through 30 degrees of freedom.
const criticalValues = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042,
]

function formatRate(rate: number) {
  const [whole, fraction] = rate.toFixed(rate < 100 ? 2 : 0).split('.')
  const grouped = whole.replace(/(?=(?:\d{3})+$)(?!\b)/g, ',')
  return fraction ? grouped + '.' + fraction : grouped
}

function sampleLabel(length: number) {
  return length + (length === 1 ? ' run' : ' runs')
}

function summarize(runner: Runner, sample: number[]) {
  let sum = 0
  for (const period of sample) sum += period
  const mean = sum / sample.length
  let squares = 0
  for (const period of sample) squares += Math.pow(period - mean, 2)
  const variance = squares / (sample.length - 1) || 0
  const deviation = Math.sqrt(variance)
  const sem = deviation / Math.sqrt(sample.length)
  const critical = criticalValues[Math.max(0, sample.length - 2)] || 1.96
  const moe = sem * critical
  return {
    sample,
    toString(this: Benchmark.IResult) {
      return `${this.name} x ${formatRate(this.hz)} ops/sec ±${this.rme.toFixed(2)}% (${sampleLabel(this.sample.length)} sampled)`
    },
    name: runner._options.name || runner._fn.name || 'anonymous',
    mean, variance, deviation, sem, moe, rme: (moe / mean) * 100 || 0, hz: 1000 / mean,
  }
}

function measure(runner: Runner, repetitions: number) {
  const options = runner._options
  const minimum = options.minTime
  return new Promise<{ repetitions: number; period: number }>((resolve, reject) => {
    const cycle = () => {
      const fn = runner._fn
      let elapsed: number
      try {
        const started = perfNow()
        for (let remaining = repetitions; remaining > 0; remaining--) fn()
        elapsed = perfNow() - started
      } catch (error) {
        reject(error)
        return
      }
      const period = elapsed / repetitions
      if (elapsed < minimum) {
        repetitions = elapsed === 0 ? repetitions * 100 : repetitions + Math.ceil((minimum - elapsed) / period)
        delay(cycle, options.delay)
      } else {
        resolve({ repetitions, period })
      }
    }
    delay(cycle, options.delay)
  })
}

const Benchmark = Class({
  className: 'Benchmark',
  initialize(this: Runner, fn: types.AnyFn, options: Benchmark.IOptions = {}) {
    this._fn = fn
    this._options = defaults(options, defaultOptions)
  },
  run(this: Runner) {
    if (this._pendingPromise) return this._pendingPromise
    const start = perfNow()
    const sample: number[] = []
    const options = this._options
    // A Benchmark is a single run. Repeated calls share its result or failure.
    this._pendingPromise = new Promise<Benchmark.IResult>((resolve, reject) => {
      const schedule = (repetitions: number) => {
        delay(() => {
          measure(this, repetitions).then(measurement => {
            sample.push(measurement.period)
            if (perfNow() - start < options.maxTime || sample.length < options.minSamples) {
              schedule(measurement.repetitions)
            } else {
              resolve(summarize(this, sample))
            }
          }).catch(reject)
        }, options.delay)
      }
      schedule(1)
    })
    return this._pendingPromise
  },
}, {
  all(benches: Array<types.AnyFn | Benchmark>, options?: Benchmark.IOptions) {
    const runs: Promise<Benchmark.IResult>[] = []
    each(benches, item => runs.push((item instanceof Benchmark ? item : new Benchmark(item as types.AnyFn, options)).run()))
    return Promise.all(runs).then(results => {
      results.toString = () => {
        const rows = [['index', 'name', 'ops/sec', 'rme', 'sampled']]
        each(results, (result, index) => {
          rows.push([String(index + 1), result.name || 'anonymous', formatRate(result.hz),
            `±${result.rme.toFixed(2)}%`, sampleLabel(result.sample.length)])
        })
        return table(rows)
      }
      return results
    })
  },
}) as unknown as {
  new(fn: types.AnyFn, options?: Benchmark.IOptions): Benchmark
  all(benches: Array<types.AnyFn | Benchmark>, options?: Benchmark.IOptions): Promise<Benchmark.IResult[]>
}

export = Benchmark
