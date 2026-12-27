// SPDX-License-Identifier: MIT
import { performance } from 'node:perf_hooks'
import { createResponseTrace } from './hdc-response-trace.mjs'

// The tracker, regular device discovery and the overview all share an HDC
// server. Count requests on their actual channels, independently of UI events.
export function createOverviewActivity(report, started = performance.now()) {
  const elapsed = () => Math.round(performance.now() - started)
  const counts = { trackerPolls: 0, trackerStarts: 0, discoveryReads: 0, overviewConnections: 0, activeOverview: 0, sockets: 0 }
  report.commandTraces = []
  report.droppedCommandTraces = 0
  let sequence = 0

  function observe({ downstream, upstream, detail }) {
    const connectionId = ++sequence
    if (detail) {
      counts.overviewConnections++
      counts.activeOverview++
    }
    counts.sockets += 2
    downstream.once('close', () => { counts.sockets-- })
    let trace, response
    // Do not record handshakes, inventory contents or raw command output.
    upstream.on('data', chunk => {
      if (!trace) return
      trace.firstDataMs ??= elapsed() - trace.startedMs
      trace.lastDataMs = elapsed() - trace.startedMs
      response.accept(chunk)
    })
    upstream.on('end', () => { if (trace) trace.upstreamEnded = true })
    upstream.on('error', () => { if (trace) trace.upstreamError = true })
    downstream.on('error', () => { if (trace) trace.downstreamError = true })
    upstream.once('close', () => {
      counts.sockets--
      if (detail) counts.activeOverview--
      if (!trace) return
      Object.assign(trace, { closed: true, elapsedMs: elapsed() - trace.startedMs, ...response.result() })
      response.disable()
    })

    // Only validated commands reach the observer.
    return (command, tracker) => {
      if (command === 'alive') counts.trackerStarts++
      if (tracker && command === 'list targets') counts.trackerPolls++
      if (!detail && command === 'shell param get') counts.discoveryReads++
      if (!command.startsWith('shell ')) return
      if (trace) {
        trace.multipleCommands = true
        response.disable()
        return
      }
      if (report.commandTraces.length >= 2000) {
        report.droppedCommandTraces++
        return
      }
      response = createResponseTrace(command)
      trace = { connectionId, phase: report.phase || 'startup', overview: detail,
        command: command.trim(), startedMs: elapsed(), closed: false, upstreamEnded: false }
      report.commandTraces.push(trace)
    }
  }

  return { observe, sample: () => ({ ...counts }) }
}

export function idleActivity(before, after) {
  return {
    idleTrackerPolls: after.trackerPolls - before.trackerPolls,
    idleTrackerRestarts: after.trackerStarts - before.trackerStarts,
    idleDiscoveryReads: after.discoveryReads - before.discoveryReads,
    idleOperationCountsUnchanged: before.activeOverview === 0 && after.activeOverview === 0 &&
      after.overviewConnections === before.overviewConnections,
  }
}
