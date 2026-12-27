// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import Class = require('./Class')
import contain = require('./contain')
import type types = require('./types')

type Handler = { selector: string; handler: types.AnyFn }
type Handlers = Handler[] & { delegateCount: number }
type Host = Element & { events?: Record<string, Handlers | undefined> }
type Group = { target: Node; entries: Handler[] }

interface DelegatedEvent {
  origEvent: Event
  curTarget: Node
  isDefaultPrevented(): boolean
  isPropagationStopped(): boolean
  isImmediatePropagationStopped(): boolean
  preventDefault(): void
  stopPropagation(): void
  stopImmediatePropagation(): void
}

const yes = () => true
const no = () => false
const EventWrapper = Class({
  className: 'Event',
  initialize(this: DelegatedEvent, event: Event) { this.origEvent = event },
  isDefaultPrevented: no,
  isPropagationStopped: no,
  isImmediatePropagationStopped: no,
  preventDefault(this: DelegatedEvent) {
    const event = this.origEvent
    this.isDefaultPrevented = yes
    if (event && event.preventDefault) event.preventDefault()
  },
  stopPropagation(this: DelegatedEvent) {
    const event = this.origEvent
    this.isPropagationStopped = yes
    if (event && event.stopPropagation) event.stopPropagation()
  },
  stopImmediatePropagation(this: DelegatedEvent) {
    const event = this.origEvent
    this.isImmediatePropagationStopped = yes
    if (event && event.stopImmediatePropagation) event.stopImmediatePropagation()
    this.stopPropagation()
  },
}) as unknown as { new(event: Event): DelegatedEvent }

function collect(root: Element, target: Node, handlers: Handlers): Group[] {
  const queue: Group[] = []
  const count = handlers.delegateCount
  // Match from the dispatch target up, excluding the root. Native queries
  // preserve root-scoped selectors (e.g. :scope) and handle text-node targets.
  if (target.nodeType) {
    for (let node = target; node !== root; node = node.parentNode || root) {
      const entries: Handler[] = []
      const matches: Record<string, boolean | undefined> = {}
      for (let index = 0; index < count; index++) {
        const entry = handlers[index]
        const selector = entry.selector + ' '
        if (matches[selector] === undefined) matches[selector] = contain(root.querySelectorAll(selector), node)
        if (matches[selector]) entries.push(entry)
      }
      if (entries.length) queue.push({ target: node, entries })
    }
  }
  if (count < handlers.length) queue.push({ target: root, entries: handlers.slice(count) })
  return queue
}

function dispatch(root: Host, native: Event): void {
  const queue = collect(root, native.target as Node, root.events![native.type]!)
  // Snapshot the queue before callbacks run, and share a wrapper for one dispatch.
  const event = new runtime.Event(native)
  for (const group of queue) {
    if (event.isPropagationStopped()) break
    event.curTarget = group.target
    for (const entry of group.entries) {
      if (event.isImmediatePropagationStopped()) break
      if (entry.handler.apply(group.target, [event]) === false) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
  }
}

function add(root: Host, type: string, selector: string, callback: types.AnyFn): void {
  const events = root.events || (root.events = {})
  let handlers = events[type]
  if (!handlers) {
    handlers = events[type] = [] as unknown as Handlers
    handlers.delegateCount = 0
    root.addEventListener(type, native => { dispatch(root, native) }, false)
  }
  const entry = { selector, handler: callback }
  if (selector) handlers.splice(handlers.delegateCount++, 0, entry)
  else handlers.push(entry)
}

function remove(root: Host, type: string, selector: string, callback: types.AnyFn): void {
  const handlers = root.events && root.events[type]
  if (!handlers) return
  for (let index = handlers.length - 1; index >= 0; index--) {
    const entry = handlers[index]
    // A falsy selector is a wildcard; loose equality accepts boxed strings.
    if ((!selector || entry.selector == selector) && entry.handler == callback) {
      handlers.splice(index, 1)
      if (entry.selector) handlers.delegateCount--
    }
  }
}

const runtime = { add, remove, Event: EventWrapper }
const delegate: {
  add(el: Element, type: string, selector: string, cb: types.AnyFn): void
  remove(el: Element, type: string, selector: string, cb: types.AnyFn): void
} = runtime

export = delegate
