// SPDX-License-Identifier: MIT
import { isAssertion } from 'common/automation/workflowVerdict'
import type { Edge, PageGraph } from './pageGraph'

export interface PageTally {
  visits: number
  checks: number
  failures: number
}

const clean = (value: string) => value.trim().normalize('NFC')

// An unseen page is a named node with no samples. Only an explicit merge
// can associate a structural fingerprint with this expectation.
export function addExpected(graph: PageGraph, value: string) {
  const name = clean(value)
  if (!name || name.length > 60 || /\p{C}/u.test(name) ||
      graph.nodes.some(n => n.name && clean(n.name) === name)) return graph
  const node = { id: graph.next, name, expected: true }
  return { ...graph, nodes: [...graph.nodes, node], next: graph.next + 1 }
}

export function setExpected(graph: PageGraph, id: number, expected: boolean) {
  const row = graph.nodes.find(n => n.id === id)
  if (!row || Boolean(row.expected) === expected) return graph
  const remove = !expected && !graph.traces.some(path => path.events.some(event =>
    [event.before, event.after].some(sample => sample && 'node' in sample && sample.node === id)))
  const nodes = remove ? graph.nodes.filter(n => n !== row)
    : graph.nodes.map(n => n === row ? { ...n, expected } : n)
  return { ...graph, nodes }
}

export function checkedPage({ before, after, state, action }: Edge) {
  if (state !== 'ok' || !isAssertion({ action })) return
  // Manual merges change the node IDs, never the observed fingerprints.
  if (before && 'node' in before && after && 'node' in after &&
      before.key === after.key && before.node === after.node) return before.node
}

export function pageCoverage(graph: PageGraph) {
  const expected = graph.nodes.filter(n => n.expected)
  if (!expected.length) return
  const pages = new Map<number, PageTally>()
  for (const node of graph.nodes) pages.set(node.id, { visits: 0, checks: 0, failures: 0 })
  const totals = {
    visits: 0, repeats: 0, actions: 0, skipped: 0, recorded: 0, cancelled: 0,
    checks: 0, unassignedChecks: 0, failures: 0, unassignedFailures: 0,
  }
  for (const trace of graph.traces) {
    // A return or a new run starts a visit. Adjacent observations on the
    // same page do not. A gap ends the visit, a platform skip does nothing.
    let last: number | undefined
    for (const event of trace.events) {
      if (event.state === 'skipped') {
        totals.skipped++
        continue
      }
      for (const point of [event.before, event.after]) {
        const id = point && 'node' in point ? point.node : undefined
        if (id && id !== last) {
          const row = pages.get(id)!
          totals.visits++
          if (row.visits) totals.repeats++
          row.visits++
        }
        last = id
      }
      if (event.state === 'recorded') totals.recorded++
      else if (event.state === 'cancelled') totals.cancelled++
      else if (event.state === 'failed') {
        totals.failures++
        if (event.before && 'node' in event.before) pages.get(event.before.node)!.failures++
        else totals.unassignedFailures++
      } else if (isAssertion(event)) {
        totals.checks++
        const id = checkedPage(event)
        if (id) pages.get(id)!.checks++
        else totals.unassignedChecks++
      } else totals.actions++
    }
  }
  const count = (field: keyof PageTally) => expected.filter(n => pages.get(n.id)![field] > 0).length
  const visited = count('visits')
  return {
    pages, totals,
    range: { expected: expected.length, visited, verified: count('checks'),
      unvisited: expected.length - visited, failed: count('failures') },
  }
}
