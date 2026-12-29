// SPDX-License-Identifier: MIT
import type { PageEvent, PageSample, PageTrace } from 'common/automation/pageMap'

export const traceLimit = 12
export interface PageNode { id: number; name?: string; review?: boolean; expected?: boolean }
export type Visit = { key: string; node: number }
type Point = Visit | Extract<PageSample, { missing: string }>
export type Edge = Omit<PageEvent, 'before' | 'after'> & { before?: Point; after?: Point }
export type Path = Omit<PageTrace, 'events'> & { events: Edge[] }
export interface PageGraph extends Pick<PageTrace, 'app' | 'platform'> {
  nodes: PageNode[]
  traces: Path[]
  next: number
}
const sides = ['before', 'after'] as const
export function observations(graph: PageGraph, id?: number) {
  return graph.traces.flatMap((trace, order) => trace.events.flatMap(event => sides.flatMap(side => {
    const visit = event[side]
    return visit && 'node' in visit && (id === undefined || visit.node === id)
      ? [{ visit, event, trace, order, side }] : []
  })))
}

export function traceCount(graphs: PageGraph[]) {
  return graphs.reduce((count, graph) => count + graph.traces.length, 0)
}

// Keep each end of each action independently editable. Never infer an edge
// across a missing sample, even between adjacent steps in the same script.
export function addTrace(graphs: PageGraph[], trace: PageTrace): PageGraph[] {
  if (traceCount(graphs) >= traceLimit) return graphs
  const { platform, app } = trace
  const found = graphs.find(graph => graph.app === app && graph.platform === platform)
  const graph: PageGraph = found ? { ...found, nodes: [...found.nodes], traces: [...found.traces] }
    : { app, platform, nodes: [], traces: [], next: 1 }
  const keys = new Map<string, number>()
  for (const { visit: { key, node } } of observations(graph)) {
    const known = keys.get(key)
    // A split makes automatic assignment ambiguous on the next run.
    keys.set(key, known === undefined || known === node ? node : 0)
  }
  const point = (sample?: PageSample): Point | undefined => {
    if (!sample || 'missing' in sample) return sample
    const key = sample.key
    let node = keys.get(key)
    if (!node) {
      const review = node === 0
      node = graph.next++
      graph.nodes.push({ id: node, ...(review && { review }) })
      keys.set(key, node)
    }
    return { node, key }
  }
  graph.traces.push({
    ...trace, events: trace.events.map(event => ({
      ...event, before: point(event.before), after: point(event.after),
    })),
  })
  // Reopening the map should show the most recently sampled application.
  return [...graphs.filter(value => value !== found), graph]
}

export function renamePage(graph: PageGraph, id: number, value: string) {
  const name = value.trim()
  if (!name || name.length > 60 || /\p{C}/u.test(name)) return graph
  return { ...graph, nodes: graph.nodes.map(node => node.id === id ? { ...node, name } : node) }
}

function assign(graph: PageGraph, matches: (visit: Visit) => boolean, node: number) {
  const point = (item?: Point) => item && 'node' in item && matches(item) ? { ...item, node } : item
  return graph.traces.map(trace => ({
    ...trace, events: trace.events.map(event => ({
      ...event, before: point(event.before), after: point(event.after),
    })),
  }))
}

export function mergePages(graph: PageGraph, from: number, to: number) {
  if (from === to || ![from, to].every(id => graph.nodes.some(node => node.id === id))) return graph
  const expected = graph.nodes.some(node => (node.id === from || node.id === to) && node.expected)
  const nodes = graph.nodes.filter(node => node.id !== from).map(node =>
    node.id === to ? { ...node, review: false, expected } : node)
  return { ...graph, nodes, traces: assign(graph, visit => visit.node === from, to) }
}

export function splitPage(graph: PageGraph, id: number, selected: Set<Visit>) {
  const here = observations(graph, id)
  const count = here.filter(({ visit }) => selected.has(visit)).length
  if (!count || count === here.length || count !== selected.size) return graph
  const nodes = [...graph.nodes, { id: graph.next }]
  return { ...graph, next: graph.next + 1, nodes, traces: assign(graph, visit => selected.has(visit), graph.next) }
}
