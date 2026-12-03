// SPDX-License-Identifier: MIT
/* module
 * env: all
 * test: all
 * since: 1.33.0
 */
import Class = require('./Class')
import Trace = require('./Trace')
import extend = require('./extend')
import isNode = require('./isNode')
import perfNow = require('./perfNow')
import some = require('./some')
import trim = require('./trim')

type Options = { pid?: number; tid?: number; processName?: string; threadName?: string }
type Scope = 'g' | 'p' | 't'
type Event = Trace.IEvent
type WorkerThreads = { threadId: number }
type WorkerLoader = { require?(id: 'worker_threads'): WorkerThreads }
declare const module: WorkerLoader
declare const process: { pid: number; getBuiltinModule?(id: 'worker_threads'): WorkerThreads }

interface Tracing {
  start(cat?: string): void
  stop(): Event[]
  metadata(name: string, args: any): void
  begin(cat: string, name: string, args?: any): void
  end(args?: any): void
  asyncBegin(cat: string, name: string, id?: string, args?: any): string
  asyncEnd(id: string, args?: any): void
  instant(cat: string, name: string, scope?: Scope, args?: any): void
  id(): string
}

interface BeginEvent {
  cat: string
  name: string
  args: any
  ts: number
}

interface Recording {
  trace: Trace
  categories: string[]
  stack: BeginEvent[]
  async: Record<string, { cat: string; name: string }>
}

interface Recorder extends Tracing {
  _pid: number
  _tid: number
  _processName: string
  _threadName: string
  _recording?: Recording
  metadata(name: string, args: any, extra?: Partial<Event>): void
}

function defaultThreadId() {
  if (!isNode) return 0
  try {
    if (process.getBuiltinModule) return process.getBuiltinModule('worker_threads').threadId
    if (typeof module !== 'undefined' && typeof module.require === 'function') {
      return module.require('worker_threads').threadId
    }
  } catch {
    // Worker threads are optional in older hosts.
  }
  return 0
}

const defaultPid = isNode ? process.pid : 0
const defaultTid = defaultThreadId()
let nextId = 0

function timestamp() { return Math.round(perfNow() * 1000) }

function categories(text: string) {
  const list = trim(text)
  // Outer whitespace is trimmed. Spacing within a comma-separated name is significant.
  return list ? list.split(',') : []
}

function record(recorder: Recorder, cat: string, name: string, ph: string, args: any = {}, extra?: Partial<Event>) {
  const active = recorder._recording
  if (!active) return
  const filter = active.categories
  if (filter.length && !some(categories(cat), category => some(filter, enabled => enabled === category))) return
  const event: Event = { name, cat, ph, ts: timestamp(), pid: recorder._pid, tid: recorder._tid, args }
  active.trace.addEvent(extend(event, extra))
}

const Tracing = Class({
  className: 'Tracing',
  initialize(this: Recorder, {
    pid = defaultPid, tid = defaultTid, processName = 'Process', threadName = 'Thread',
  }: Options = {}) {
    this._pid = pid
    this._tid = tid
    this._processName = processName
    this._threadName = threadName
  },
  start(this: Recorder, cat = '') {
    const enabled = categories(cat)
    if (enabled.length) enabled.push('__metadata')
    this._recording = { trace: new Trace([]), categories: enabled, stack: [], async: {} }
    this.metadata('process_name', { name: this._processName }, { tid: 0, ts: 0 })
    this.metadata('thread_name', { name: this._threadName }, { ts: 0 })
  },
  stop(this: Recorder) {
    const active = this._recording
    if (!active) throw new Error('Need to call start first')
    delete this._recording
    return active.trace.toJSON()
  },
  metadata(this: Recorder, name: string, args: any, extra?: Partial<Event>) {
    record(this, '__metadata', name, 'M', args, extra)
  },
  begin(this: Recorder, cat: string, name: string, args: any = {}) {
    this._recording?.stack.push({ name, cat, args, ts: timestamp() })
  },
  end(this: Recorder, args?: any) {
    const active = this._recording
    if (!active) return
    const begin = active.stack.pop()
    if (!begin) throw new Error('Need to call begin first')
    const merged = extend(begin.args, args)
    record(this, begin.cat, begin.name, 'X', merged, { ts: begin.ts, dur: timestamp() - begin.ts })
  },
  asyncBegin(this: Recorder, cat: string, name: string, id = this.id(), args: any = {}) {
    const active = this._recording
    if (active) {
      active.async[id] = { cat, name }
      record(this, cat, name, 'b', args, { id })
    }
    return id
  },
  asyncEnd(this: Recorder, id: string, args: any = {}) {
    const active = this._recording
    if (!active) return
    const begin = active.async[id]
    if (!begin) throw new Error('Need to call async begin first')
    delete active.async[id]
    record(this, begin.cat, begin.name, 'e', args, { id })
  },
  instant(this: Recorder, cat: string, name: string, scope: Scope = 't', args?: any) {
    record(this, cat, name, 'I', args, { s: scope })
  },
  id() { return '0x' + (nextId++).toString(16) },
}) as unknown as { new(options?: Options): Tracing }

export = Tracing
