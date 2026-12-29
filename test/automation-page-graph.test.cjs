// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { addTrace, mergePages, observations, renamePage, splitPage, traceLimit } =
  load('src/renderer/main/components/devices/pageGraph.ts')
const event = (index, before, after, action = 'tap') => ({
  index, action, state: 'ok', before: { key: before }, after: { key: after },
})
const fixture = (app = 'org.example', runId = 1) => ({
  source: 'workflow', app, platform: 'android', version: 'a'.repeat(64), runId, events: [
    event(1, 'home', 'search'), event(2, 'search', 'detail'), event(3, 'detail', 'search', 'back'),
    event(4, 'search', 'search', 'pause'),
    { ...event(5, 'search', 'hidden'), after: { missing: 'outside' } },
    { ...event(6, 'hidden', 'home'), before: { missing: 'incomplete' } },
  ],
})
const edges = scope => scope.traces.flatMap(t => t.events.map(e => [e.before?.node, e.after?.node]))
test('home → search → details → back retains loops, gaps and step provenance through corrections', () => {
  const [original] = addTrace([], fixture())
  assert.equal(original.nodes.length, 3)
  assert.deepEqual(edges(original), [[1, 2], [2, 3], [3, 2], [2, 2], [2, undefined], [undefined, 1]])
  const scope = renamePage(original, 2, ' Search ')
  assert.equal(scope.nodes[1].name, 'Search')
  assert.equal(original.nodes[1].name, undefined)
  assert.equal(renamePage(scope, 2, ' '), scope)
  const here = observations(scope, 2)
  assert.deepEqual(here.map(({ event, side }) => [event.index, side]), [
    [1, 'after'], [2, 'before'], [3, 'after'], [4, 'before'], [4, 'after'], [5, 'before'],
  ])
  assert.equal(splitPage(scope, 2, new Set(here.map(v => v.visit))), scope)
  const split = splitPage(scope, 2, new Set(here.slice(2).map(v => v.visit)))
  assert.deepEqual(edges(split), [[1, 2], [2, 3], [3, 4], [4, 4], [4, undefined], [undefined, 1]])
  assert.equal(observations(split, 4)[0].trace.runId, 1)
  assert.equal(observations(split, 4)[0].event.action, 'back')
  assert.equal(mergePages(split, 4, 88), split)
  const merged = mergePages(split, 4, 2)
  assert.deepEqual(edges(merged), edges(original))
  const [again] = addTrace([merged], fixture(undefined, 2))
  assert.equal(again.nodes.length, 3)
  assert.equal(again.nodes[1].name, 'Search')
  assert.equal(again.traces.length, 2)
  const [ambiguous] = addTrace([split], fixture(undefined, 3))
  assert.ok(![2, 4].includes(ambiguous.traces[1].events[0].after.node))
  assert.equal(ambiguous.nodes.at(-1).review, true)
})
test('a manual merge survives another run, while different app/platform grants stay isolated and bounded', () => {
  const [initial] = addTrace([], fixture())
  const combined = mergePages(initial, 2, 1)
  let maps = addTrace([combined], fixture(undefined, 2))
  assert.equal(maps[0].nodes.length, 2)
  assert.deepEqual(edges(maps[0])[6], [1, 1])
  maps = addTrace(maps, fixture('org.other'))
  maps = addTrace(maps, { ...fixture(), platform: 'ios' })
  assert.equal(maps.length, 3)
  assert.equal(maps[0].traces.length, 2)
  assert.deepEqual(maps.map(m => m.nodes.length), [2, 3, 3])
  for (let i = 4; i < traceLimit; i++) maps = addTrace(maps, fixture(undefined, i))
  assert.equal(addTrace(maps, fixture()), maps)
})
