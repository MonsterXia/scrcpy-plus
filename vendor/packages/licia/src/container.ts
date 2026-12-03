// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: node
 * test: manual
 * since: 1.35.0
 */
import cgroup = require('./cgroup')
import perfNow = require('./perfNow')
import sleep = require('./sleep')
import memoize = require('./memoize')
import each = require('./each')
import isEmpty = require('./isEmpty')
import sum = require('./sum')
import isNaN = require('./isNaN')

interface CpuInfo {
  times: { user: number; sys: number; nice: number; irq: number; idle: number }
}
declare function require(name: 'os'): { cpus(): CpuInfo[]; totalmem(): number }
const os = require('os')

const cpuNum: () => number = memoize(() => cgroup.cpuset.cpus().effective.length)
const defaultPeriod = 50
let lastUsage = 0
let lastNow = 0
let lastCpuLoad = 0
let lastAllCpus: CpuInfo[] = []

function cpuUsage(...[period = 0]: [number?]): Promise<number> {
  if (!period && !lastNow) period = defaultPeriod
  let now = lastNow
  let usage = lastUsage
  if (period) {
    now = perfNow() * 1000
    usage = cgroup.cpu.stat().usage
  }
  return new Promise(resolve => {
    sleep(period).then(() => {
      lastUsage = cgroup.cpu.stat().usage
      const delta = lastUsage - usage
      lastNow = perfNow() * 1000
      resolve(delta / (lastNow - now))
    })
  })
}

function cpuLoad(...[period = 0]: [number?]): Promise<number> {
  const cpus = cgroup.cpuset.cpus().effective
  return Promise.all([cpuUsage(period), sampleCpus(cpus, period)]).then(([usage, samples]) => {
    let load = sum.apply(null, samples) / cpus.length
    const max = cgroup.cpu.max()
    if (max !== Infinity) {
      const quotaLoad = usage / max
      if (quotaLoad > load) load = quotaLoad
    }
    if (isNaN(load)) return lastCpuLoad
    lastCpuLoad = load
    return load
  })
}

function sampleCpus(cpus: number[], period: number): Promise<number[]> {
  const loads: number[] = []
  if (!period && isEmpty(lastAllCpus)) period = defaultPeriod
  const previous = period ? os.cpus() : lastAllCpus
  return new Promise(resolve => {
    sleep(period).then(() => {
      lastAllCpus = os.cpus()
      each(cpus, (cpu, index) => { loads[index] = calculateLoad(previous[cpu], lastAllCpus[cpu]) })
      resolve(loads)
    })
  })
}

function calculateLoad(previous: CpuInfo, current: CpuInfo): number {
  const last = previous.times
  const times = current.times
  const lastLoad = last.user + last.sys + last.nice + last.irq
  const lastTick = lastLoad + last.idle
  const load = times.user + times.sys + times.nice + times.irq
  const tick = load + times.idle
  return (load - lastLoad) / (tick - lastTick)
}

function memUsage(): number { return cgroup.memory.current() }
function memLoad(): number {
  let max = os.totalmem()
  const cap = cgroup.memory.max()
  if (cap < max) max = cap
  return memUsage() / max
}

const container: {
  cpuNum(): number
  cpuUsage(period?: number): Promise<number>
  cpuLoad(period?: number): Promise<number>
  memUsage(): number
  memLoad(): number
} = { cpuNum, cpuUsage, cpuLoad, memUsage, memLoad }
export = container
