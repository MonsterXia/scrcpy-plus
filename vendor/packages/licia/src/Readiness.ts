/// <reference lib="es2015.promise" />
// SPDX-License-Identifier: MIT
import Class = require('./Class')
import toArr = require('./toArr')

type Tasks = string | string[]
type Callback = (...args: any[]) => any
interface Readiness {
  signal(tasks: Tasks): void
  isReady(tasks: Tasks): boolean
  ready(tasks: Tasks, fn?: Callback): Promise<void>
}

interface Gates {
  _promises: Record<string, Promise<void>>
  _resolves: Record<string, (() => void) | undefined>
}

function select(host: Gates, tasks: Tasks) {
  const names = toArr(tasks) as string[]
  const entries: { name: string; promise: Promise<void>; resolve?: () => void }[] = []
  // An array getter may signal a previous task while the selection is being read.
  for (let i = 0, length = names.length; i < length; i++) {
    const name = names[i]
    if (!host._promises[name]) {
      host._promises[name] = new Promise<void>(resolve => { host._resolves[name] = resolve })
    }
    entries.push({ name, promise: host._promises[name], resolve: host._resolves[name] })
  }
  return entries
}

const Readiness = Class({
  className: 'Readiness',
  initialize(this: Gates) {
    // Existing callers can query ordinary Object keys as already-resolved tasks.
    this._promises = {}
    this._resolves = Object.create(null)
  },
  signal(this: Gates, tasks: Tasks) {
    for (const entry of select(this, tasks)) {
      if (entry.resolve) {
        delete this._resolves[entry.name]
        entry.resolve()
      }
    }
  },
  isReady(this: Gates, tasks: Tasks) {
    return select(this, tasks).every(entry => !entry.resolve)
  },
  ready(this: Gates, tasks: Tasks, ...[fn = () => {}]: [Callback?]) {
    return Promise.all(select(this, tasks).map(entry => entry.promise)).then(fn)
  },
}) as unknown as { new(): Readiness; prototype: Readiness }

export = Readiness
