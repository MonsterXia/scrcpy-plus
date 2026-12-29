// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { pageConnection } = load('src/common/automation/pageMap.ts')
const { addTrace, mergePages, observations, renamePage, splitPage } =
  load('src/renderer/main/components/devices/pageGraph.ts')
const { addExpected, setExpected, pageCoverage, checkedPage } =
  load('src/renderer/main/components/devices/pageCoverage.ts')
const app = 'org.example.shop'
const trace = (events, runId = 1) => ({
  app, source: 'workflow', runId, platform: 'android', version: 'a'.repeat(64),
  events: events.map(([action, before, after, state = 'ok'], i) => ({
    action, index: i + 1, state,
    before: before && { key: before }, after: after && { key: after },
  })),
})
const include = (graph, ...ids) => ids.reduce((g, id) => setExpected(g, id, true), graph)
const first = trace([
  ['tap', 'home', 'search'], ['tap', 'search', 'detail'], ['back', 'detail', 'search'],
  ['pause', 'search', 'search'], ['assert_text', undefined, undefined, 'skipped'],
  ['assert_text', 'search', undefined, 'failed'],
])

test('only the expected set defines the denominator, independent of steps, visits or retries', () => {
  const [path] = addTrace([], first)
  assert.equal(pageCoverage(path), undefined)
  const graph = addExpected(include(path, 1, 2, 3), '  Checkout  ')
  assert.equal(graph.nodes.at(-1).name, 'Checkout')
  assert.equal(pageCoverage(path), undefined)
  assert.deepEqual(pageCoverage(graph).range, { expected: 4, visited: 3, verified: 0, unvisited: 1, failed: 1 })
  const [retry] = addTrace([graph], {
    ...trace([['pause', 'search', 'search'], ['assert_text', 'search', 'search']], 2), retryOf: 1,
  })
  const { pages, range, totals } = pageCoverage(retry)
  assert.deepEqual(range, { expected: 4, visited: 3, verified: 1, unvisited: 1, failed: 1 })
  assert.deepEqual(pages.get(2), { visits: 3, checks: 1, failures: 1 })
  assert.deepEqual(pages.get(4), { visits: 0, checks: 0, failures: 0 })
  assert.deepEqual(totals, {
    visits: 5, repeats: 2, actions: 5, skipped: 1, recorded: 0, cancelled: 0,
    checks: 1, unassignedChecks: 0, failures: 1, unassignedFailures: 0,
  })
  assert.deepEqual(observations(retry, 2).filter(x => x.event.index === 6 || x.trace.retryOf && x.side === 'after')
    .map(x => [x.trace.runId, x.trace.retryOf, x.event.index]), [[1, undefined, 6], [2, 1, 1], [2, 1, 2]])
  assert.deepEqual(pageCoverage(setExpected(retry, 2, false)).range,
    { expected: 3, visited: 2, verified: 0, unvisited: 1, failed: 0 })
  assert.equal(pageCoverage([1, 2, 3, 4].reduce((g, id) => setExpected(g, id, false), retry)), undefined)
})

test('placeholders are local to an app and platform, never auto-matched by name or counted after removal', () => {
  const [base] = addTrace([], trace([]))
  const g = addExpected(base, 'Search')
  for (const bad of [' ', 'Search  ', 'x'.repeat(61), 'x\u202ey', '\u0001']) assert.equal(addExpected(g, bad), g)
  assert.equal(setExpected(g, 0, true), g)
  assert.equal(setExpected(g, 1, true), g)
  assert.equal(setExpected(g, 1, false).nodes.length, 0)
  const sample = trace([['tap', 'Search', 'Search']])
  const [old, otherApp, otherPlatform] = addTrace(addTrace([g], { ...sample, app: 'org.other' }),
    { ...sample, platform: 'ios' })
  assert.equal(old, g)
  assert.equal(pageCoverage(otherApp), undefined)
  assert.equal(pageCoverage(otherPlatform), undefined)
  const [newPath] = addTrace([old], sample)
  assert.equal(newPath.nodes.length, 2)
  assert.equal(pageCoverage(newPath).range.unvisited, 1)
  for (const [from, to] of [[1, 2], [2, 1]]) {
    const merged = mergePages(newPath, from, to)
    assert.equal(pageCoverage(merged).range.visited, 1)
    assert.equal(merged.nodes[0].expected, true)
    assert.equal(pageCoverage(mergePages(include(newPath, 2), from, to)).range.expected, 1)
    const off = setExpected(merged, to, false)
    assert.equal(off.nodes.length, 1)
    assert.equal(observations(off, to).length, 2)
    assert.equal(pageCoverage(off), undefined)
  }
  assert.equal(addExpected(renamePage(newPath, 2, 'Café'), 'Cafe\u0301').nodes.length, 2)
})

test('only a successful assertion on the same observed and edited page earns verification', () => {
  const source = trace([
    ['wait', 'a', 'a'], ['assert_text', 'a', undefined], ['assert_app', 'a', 'b'],
    ['assert_not_text', 'b', 'b'], ['assert_text', 'b', 'b'], ['assert_app', 'b', 'b'],
    ['assert_text', undefined, 'a', 'failed'], ['tap', 'a', undefined, 'cancelled'],
    ['assert_text', undefined, undefined, 'skipped'],
  ])
  source.events[1].after = { missing: 'changed' }
  const g = include(addTrace([], source)[0], 1, 2)
  const { pages, totals } = pageCoverage(g)
  assert.deepEqual(pages.get(1), { visits: 3, checks: 0, failures: 0 })
  assert.deepEqual(pages.get(2), { visits: 1, checks: 3, failures: 0 })
  assert.equal(totals.unassignedChecks, 2)
  assert.equal(totals.unassignedFailures, 1)
  assert.equal(totals.cancelled, 1)
  assert.equal(totals.skipped, 1)
  const merged = mergePages(g, 1, 2)
  assert.equal(checkedPage(merged.traces[0].events[2]), undefined)
  assert.equal(pageCoverage(merged).pages.get(2).checks, 3)
  const split = splitPage(g, 2, new Set([g.traces[0].events[4].after]))
  assert.equal(checkedPage(split.traces[0].events[4]), undefined)
  assert.equal(pageCoverage(split).range.expected, 2)
  assert.equal(pageCoverage(split).pages.get(2).checks, 2)
  assert.equal(pageCoverage(split).pages.get(3).checks, 0)
  const [manual] = addTrace([g], { ...trace([['tap', 'a', 'b', 'recorded']]), source: 'recording' })
  const result = pageCoverage(manual)
  assert.equal(result.totals.actions, 1)
  assert.equal(result.totals.recorded, 1)
  assert.equal(result.range.verified, 1)
})

test('a real desktop run, platform skip, failed assertion and retry keep both outcomes and source versions', async () => {
  const device = 'android:shop'
  let ready = false
  const f = fixture([device], async op => {
    if (op === 'apps.top') return { name: app }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 1080, height: 2400 },
      bytes: Buffer.from('<hierarchy rotation="0"><node class="TextView" package="' + app +
        '" text="' + (ready ? 'Ready' : 'Loading') + '" bounds="[50,100][580,250]"/></hierarchy>'),
    }
    if (op === 'screen.capture') throw Error('No failure image')
  })
  const pageMap = { device, app, platform: 'android', connection: pageConnection(f.devices, device) }
  const steps = [{ action: 'pause', ms: 1 }, { action: 'assert_text', text: 'Skip', platform: 'ios' },
    { action: 'assert_text', text: 'Ready' }]
  const failed = await f.run(steps, { pageMap })
  assert.equal(failed.report.passed, false)
  assert.deepEqual(failed.pageTrace.events.map(e => e.state), ['ok', 'skipped', 'failed'])
  const base = addExpected(include(addTrace([], failed.pageTrace)[0], 1), 'Checkout')
  ready = true
  const retry = await f.run(steps, { pageMap, retryOf: failed.runInfo.id })
  assert.equal(retry.report.passed, true)
  assert.equal(retry.pageTrace.retryOf, failed.runInfo.id)
  assert.notEqual(retry.pageTrace.runId, failed.runInfo.id)
  assert.equal(retry.pageTrace.version, failed.pageTrace.version)
  const [both] = addTrace([base], retry.pageTrace)
  const { pages, totals, range } = pageCoverage(both)
  assert.deepEqual(range, { expected: 2, visited: 1, verified: 1, unvisited: 1, failed: 1 })
  assert.deepEqual(pages.get(1), { visits: 2, checks: 1, failures: 1 })
  assert.equal(totals.skipped, 2)
  assert.equal(totals.actions, 2)
  assert.equal(totals.repeats, 1)
  assert.doesNotMatch(JSON.stringify([failed.report, retry.report, both]), /pageCoverage|expectedPages|Loading/)
})
