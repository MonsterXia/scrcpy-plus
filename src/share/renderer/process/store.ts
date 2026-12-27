// SPDX-License-Identifier: MIT
import { action, computed, makeObservable, observable, runInAction } from 'mobx'
import type { DesktopProcess } from '../../common/types'
import fileSize from '@scrcpy-plus/utilities/fileSize'
import BaseStore from '../store/BaseStore'


export function formatMemory(bytes: number) {
  return fileSize(bytes) + 'B'
}

class ProcessStore extends BaseStore {
  processes: DesktopProcess[] = []
  process: DesktopProcess | null = null
  filter = ''
  error = false
  loading = false
  private session = 0
  private active = false
  private pending?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>

  constructor() {
    super()
    makeObservable(this, {
      processes: observable.ref, process: observable.ref, filter: observable,
      error: observable, loading: observable, visible: computed,
      select: action, setFilter: action, stop: action, refresh: action,
    })
  }

  get visible() {
    const query = this.filter.trim().toLowerCase()
    if (!query) return this.processes
    return this.processes.filter(row => [row.name, row.type, String(row.pid),
      row.cpu.toFixed(1), formatMemory(row.memory * 1024)]
      .some(field => field.toLowerCase().includes(query)))
  }

  select(row: DesktopProcess | number | null) {
    this.process = this.visible.find(entry => typeof row === 'number' ? entry.pid === row : entry === row) ?? null
  }

  setFilter(value: string) {
    this.filter = value
    if (this.process) this.select(this.process)
  }

  start() {
    if (!this.active) {
      this.active = true
      void this.refresh()
    }
    const session = this.session
    return () => { if (this.session === session) this.stop() }
  }

  stop() {
    this.active = false
    this.session++
    clearTimeout(this.timer)
    this.pending = undefined
    this.loading = false
    this.process = null
    this.processes = []
    this.error = false
  }

  refresh() {
    if (!this.active) return Promise.resolve()
    if (this.pending) return this.pending
    clearTimeout(this.timer)
    const session = this.session
    this.loading = true
    this.pending = this.read(session).finally(() => {
      if (this.session !== session) return
      runInAction(() => { this.loading = false })
      this.pending = undefined
      this.timer = setTimeout(() => { void this.refresh() }, 2000)
    })
    return this.pending
  }

  private async read(session: number) {
    try {
      const rows = await main.getProcessData()
      if (this.session === session) runInAction(() => {
        this.processes = rows
        const previous = this.process
        if (previous) this.process = this.visible.find(row => row.pid === previous.pid &&
          row.creationTime === previous.creationTime && row.type === previous.type && row.managed === previous.managed) ?? null
        this.error = false
      })
    } catch {
      if (this.session === session) runInAction(() => {
        this.error = true
      })
    }
  }
}

export default new ProcessStore()
