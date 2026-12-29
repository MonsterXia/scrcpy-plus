// SPDX-License-Identifier: MIT
import type { AndroidProcessSample, LabReading, LabRequest } from '../../common/androidPerformance'
import type { WorkflowSelection, WorkflowTimeline } from '../../common/automation/desktopWorkflow'
import { invalid, isRecord } from '../../common/automation/protocol'

export interface WorkflowSampler {
  request(input: LabRequest): Promise<LabReading>
  close(): Promise<void>
}

function counter(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,16}$/.test(value) && Number.isSafeInteger(Number(value))
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

// Sampling is a desktop run option, never part of the portable script. The
// submitted process identity only restricts which foreground readings we keep.
export function parseSelections(value: unknown, devices: string[]): WorkflowSelection[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > devices.length) invalid()
  const remaining = new Set(devices)
  return Array.from(value, item => {
    if (!isRecord(item) || Object.keys(item).some(k => !['device', 'attachment', 'bundle', 'target', 'start'].includes(k))) invalid()
    const { device, attachment, bundle, target, start } = item
    if (typeof device !== 'string' || !/^android:\S{1,248}$/.test(device) || !remaining.delete(device) ||
        !positive(attachment) || typeof bundle !== 'string' || !/^[\w.]{1,255}$/.test(bundle) || !counter(start) ||
        !isRecord(target) || Object.keys(target).some(k => !['generation', 'user', 'uid', 'pid', 'name'].includes(k))) invalid()
    const { generation, user, uid, pid, name } = target
    if (!positive(generation) || !positive(pid) || pid > 0x7fffffff ||
        !counter(user) || !counter(uid) || Math.floor(Number(uid) / 100000) !== Number(user) ||
        typeof name !== 'string' || !/^[^\s\0/]{1,512}$/.test(name)) invalid()
    return { device, attachment, bundle, start, target: { generation, user, uid, pid, name } }
  })
}

interface Column {
  selected: WorkflowSelection
  id: string
  result: WorkflowTimeline
  generation?: number
  timer?: ReturnType<typeof setTimeout>
  active?: boolean
}

function checked(column: Column, { target, sample, bundle }: LabReading): AndroidProcessSample {
  const selected = column.selected
  const expected = selected.target
  // The preview may already have returned its ADB lease. Pin the first
  // generation inside this run, but require the original attachment throughout.
  column.generation ??= target?.generation
  if (bundle && bundle !== selected.bundle) {
    column.result.foregroundChanged = true
    return { state: 'changed' }
  }
  if ((target && (target.generation !== column.generation || target.user !== expected.user || target.uid !== expected.uid ||
        target.pid !== expected.pid || target.name !== expected.name)) ||
      (sample.state === 'ok' && sample.start !== selected.start)) return { state: 'changed' }
  if (sample.state === 'ok' && (!bundle || !target)) return { state: 'unavailable' }
  return sample
}

export class WorkflowPerformance {
  private columns = new Map<string, Column>()
  private sampler?: WorkflowSampler
  private cleanup: Promise<void>[] = []

  constructor(runId: number, selections: WorkflowSelection[], private signal: AbortSignal, create?: () => WorkflowSampler) {
    for (const [i, selected] of selections.entries()) {
      const { device, bundle, target: { name, pid } } = selected
      this.columns.set(device, {
        selected, id: runId + ':' + i,
        result: { runId, device, bundle, process: { name, pid }, steps: [], samples: [] },
      })
    }
    try { this.sampler = create?.() }
    catch { /* Keep the step timings even if the optional sampler is unavailable. */ }
    signal.addEventListener('abort', this.stopAll, { once: true })
  }

  start(device: string) {
    const column = this.columns.get(device)
    if (!column || this.signal.aborted) return
    column.active = true
    void this.read(column)
  }

  private async read(column: Column) {
    const { id, selected: { device, attachment } } = column
    const time = Date.now()
    let sample: AndroidProcessSample = { state: 'unavailable' }
    try {
      if (this.sampler) {
        const reading = await this.sampler.request({ command: 'read', id, key: device, attachment })
        if (!column.active) return
        sample = checked(column, reading)
      }
    } catch { /* A failed read leaves a gap in this device's series. */ }
    if (!column.active) return
    column.result.samples.push({ time, end: Date.now(), sample })
    if (!this.sampler || sample.state === 'changed' || sample.state === 'gone') this.stop(device)
    else column.timer = setTimeout(() => void this.read(column), 2000)
  }

  step(device: string, index: number, start: number, end: number, state: WorkflowTimeline['steps'][number]['state']) {
    this.columns.get(device)?.result.steps.push({ index, start, end, state })
  }

  stop(device: string) {
    const column = this.columns.get(device)
    if (!column?.active) return
    column.active = false
    clearTimeout(column.timer)
    this.cleanup.push(this.release(column.id))
  }

  private async release(id: string) {
    try { await this.sampler?.request({ command: 'stop', id }) }
    catch { /* close() also releases remaining columns in this run's sampler. */ }
  }

  private stopAll = () => {
    for (const device of this.columns.keys()) this.stop(device)
  }

  async close() {
    this.signal.removeEventListener('abort', this.stopAll)
    this.stopAll()
    await Promise.all(this.cleanup)
    try { await this.sampler?.close() }
    catch { console.warn('Workflow performance cleanup unconfirmed') }
  }

  results() {
    return Array.from(this.columns.values(), column => column.result).filter(row => row.steps.length)
  }
}
