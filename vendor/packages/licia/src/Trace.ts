// SPDX-License-Identifier: MIT
/* module
 * env: all
 * test: node
 * since: 1.33.0
 */
import Class = require('./Class')
import each = require('./each')
import map = require('./map')
import values = require('./values')

declare namespace Trace {
  interface IEvent {
    name: string
    cat: string
    ph: string
    ts: number
    pid: number
    tid: number
    args: any
    [key: string]: any
  }
  interface Process {
    id(): string
    name(): string
    addEvent(event: IEvent): void
    rmEvent(event: IEvent): void
    getThread(id: number): Thread
    rmThread(id: number): void
    threads(): Thread[]
    toJSON(): IEvent[]
  }
  interface Thread {
    id(): string
    name(): string
    addEvent(event: IEvent): void
    rmEvent(event: IEvent): void
    events(): IEvent[]
    toJSON(): IEvent[]
  }
}

interface Trace {
  addEvent(event: Trace.IEvent): any
  rmEvent(event: Trace.IEvent): any
  getProcess(id: number): Trace.Process
  rmProcess(id: number): void
  processes(): Trace.Process[]
  toJSON(): Trace.IEvent[]
}

type Event = Trace.IEvent
type Metadata = Record<string, any>

interface ProcessState {
  _id: number
  _name: string
  _threads: Record<number, Trace.Thread>
  _metadata: Metadata
  getThread(id: number): Trace.Thread
  threads(): Trace.Thread[]
}

interface ThreadState {
  _id: number
  _pid: number
  _name: string
  _events: Event[]
  _metadata: Metadata
  events(): Event[]
}

interface TraceState extends Trace {
  _processes: Record<number, Trace.Process>
}

function metadataEvents(pid: number, tid: number, fields: Metadata) {
  const events: Event[] = []
  each(fields, (args, name) => events.push({ args, cat: '__metadata', name, ph: 'M', pid, tid, ts: 0 }))
  return events
}

function appendEvents<T extends { toJSON(): Event[] }>(events: Event[], sources: T[]) {
  for (const source of sources) {
    for (const event of source.toJSON()) events.push(event)
  }
  return events
}

const TraceThread = Class({
  className: 'Thread',
  initialize(this: ThreadState, id: number, pid: number) {
    this._id = id
    this._pid = pid
    this._name = ''
    this._events = []
    this._metadata = {}
  },
  id(this: ThreadState) { return this._id },
  name(this: ThreadState) { return this._name },
  addEvent(this: ThreadState, event: Event) {
    if (event.cat !== '__metadata') {
      this._events.push(event)
      return
    }
    if (event.name === 'thread_name') this._name = event.args.name
    this._metadata[event.name] = event.args
  },
  rmEvent(this: ThreadState, event: Event) {
    // The published removal behavior uses splice's negative index for a miss.
    this._events.splice(this._events.indexOf(event), 1)
  },
  events(this: ThreadState) { return map(this._events, event => event) },
  toJSON(this: ThreadState) {
    const events = metadataEvents(this._pid, this._id, this._metadata)
    each(this.events(), event => events.push(event))
    return events
  },
}) as unknown as { new(id: number, pid: number): Trace.Thread }

const TraceProcess = Class({
  className: 'Process',
  initialize(this: ProcessState, id: number) {
    this._id = id
    this._name = ''
    this._threads = {}
    this._metadata = {}
  },
  id(this: ProcessState) { return this._id },
  name(this: ProcessState) { return this._name },
  addEvent(this: ProcessState, event: Event) {
    if (event.cat === '__metadata') {
      if (event.name === 'process_name') this._name = event.args.name
      if (event.tid === 0) {
        this._metadata[event.name] = event.args
        return
      }
    }
    this.getThread(event.tid).addEvent(event)
  },
  rmEvent(this: ProcessState, event: Event) {
    this.getThread(event.tid).rmEvent(event)
  },
  getThread(this: ProcessState, id: number) {
    return this._threads[id] || (this._threads[id] = new TraceThread(id, this._id))
  },
  rmThread(this: ProcessState, id: number) { delete this._threads[id] },
  threads(this: ProcessState) { return values(this._threads) },
  toJSON(this: ProcessState) {
    return appendEvents(metadataEvents(this._id, 0, this._metadata), this.threads())
  },
}) as unknown as { new(id: number): Trace.Process }

const Trace = Class({
  className: 'Trace',
  initialize(this: TraceState, events: Event[] = []) {
    this._processes = {}
    each(events, event => this.addEvent(event))
  },
  addEvent(this: TraceState, event: Event) {
    this.getProcess(event.pid).addEvent(event)
  },
  rmEvent(this: TraceState, event: Event) {
    this.getProcess(event.pid).rmEvent(event)
  },
  getProcess(this: TraceState, id: number) {
    return this._processes[id] || (this._processes[id] = new TraceProcess(id))
  },
  rmProcess(this: TraceState, id: number) { delete this._processes[id] },
  processes(this: TraceState) { return values(this._processes) },
  toJSON(this: TraceState) { return appendEvents([], this.processes()) },
}) as unknown as {
  new(events: Event[]): Trace
  // These constructor types were published with the namespace declarations.
  Process: new(id: any) => Trace.Process
  Thread: new(id: any, pid: any) => Trace.Thread
}

export = Trace
