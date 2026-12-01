// SPDX-License-Identifier: MIT

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { autorun, isObservable, runInAction } = require('mobx')
const { setup, load } = require('./helpers/workspace-renderer.cjs')

setup()
const tick = () => new Promise(setImmediate)

function fixture() {
  const reads = []
  const writes = []
  const main = {
    getMainStore(section) {
      const read = Promise.withResolvers()
      reads.push({ section, ...read })
      return read.promise
    },
    setMainStore(section, data) {
      const write = Promise.withResolvers()
      writes.push({ section, data, ...write })
      return write.promise
    },
  }
  const modules = new Map()
  function open(name) {
    const entry = 'src/renderer/main/store/' + name.toLowerCase() + '.ts'
    const Panel = load(entry, {}, { main }, modules)[name]
    return new Panel()
  }
  return { open, reads, writes }
}

test('each panel reads its own record, keeping immediate, observable defaults', async t => {
  const { open, reads, writes } = fixture()
  const application = open('Application')
  const layout = open('Layout')
  const process = open('Process')
  assert.deepEqual(reads.map(read => read.section), ['application', 'layout', 'process'])
  const states = []
  t.after(autorun(() => {
    states.push([
      application.itemSize, application.sysBundle, application.listView,
      layout.border, layout.attribute, [...layout.weights], process.onlyBundle,
    ])
  }))
  assert.deepEqual(states, [[48, false, false, true, false, [30, 70, 30], false]])
  reads[2].resolve({ onlyBundle: true })
  reads[0].resolve({ itemSize: 36, listView: true, oldPanelStyle: 'small' })
  reads[1].resolve({ weights: [20, 60, 20], border: false, attribute: true })
  await tick()
  assert.deepEqual(states.at(-1), [36, false, true, false, true, [20, 60, 20], true])
  assert.equal(states.length, 4)
  assert.equal(application.oldPanelStyle, 'small')
  assert.equal(layout.oldPanelStyle, undefined)
  assert.deepEqual(writes, [])
  const reload = application.init()
  assert.equal(reads.length, 4)
  reads[3].resolve({ sysBundle: true, oldPanelStyle: 'large' })
  await reload
  assert.equal(application.oldPanelStyle, 'large')
  assert.deepEqual(states.at(-1), [36, true, true, false, true, [20, 60, 20], true])
  assert.deepEqual(writes, [])
})

test('set publishes the change immediately and awaits its complete, cloneable section write', async t => {
  const { open, reads, writes } = fixture()
  const layout = open('Layout')
  reads[0].resolve({ border: false, oldField: 'keep readable' })
  await tick()
  const states = []
  t.after(autorun(() => states.push([...layout.weights])))
  let completed = false
  const writing = layout.set('weights', [21, 55, 24]).then(() => { completed = true })
  assert.deepEqual(states, [[30, 70, 30], [21, 55, 24]])
  assert.equal(writes.length, 1)
  assert.equal(writes[0].section, 'layout')
  const data = writes[0].data
  assert.equal(isObservable(data), false)
  assert.equal(isObservable(data.weights), false)
  assert.deepEqual(structuredClone(data), { border: false, attribute: false, weights: [21, 55, 24] })
  runInAction(() => { layout.weights[0] = 20 })
  assert.equal(data.weights[0], 21)
  await tick()
  assert.equal(completed, false)
  writes[0].resolve()
  await writing
  assert.equal(completed, true)
})

test('an edit racing initial hydration retains both the edit and stored sibling fields', async () => {
  const { open, reads, writes } = fixture()
  const application = open('Application')
  const saving = application.set('listView', true)
  assert.equal(application.listView, true)
  assert.deepEqual(writes, [])
  reads[0].resolve({ itemSize: 96, sysBundle: true, listView: false })
  await tick()
  assert.equal(application.listView, true)
  assert.deepEqual(structuredClone(writes[0].data), { listView: true, sysBundle: true, itemSize: 96 })
  assert.equal(writes[0].section, 'application')
  writes[0].resolve()
  await saving
})

test('set accepts legacy data keys during and after hydration and persists only named preferences', async () => {
  const { open, reads, writes } = fixture()
  const application = open('Application')
  const early = application.set('oldPanelStyle', 'small')
  assert.equal(application.oldPanelStyle, 'small')
  reads[0].resolve({ oldPanelStyle: 'large', itemSize: 72, listView: true })
  await tick()
  assert.equal(application.oldPanelStyle, 'small')
  const expected = { itemSize: 72, listView: true, sysBundle: false }
  assert.deepEqual(structuredClone(writes[0].data), expected)
  writes[0].resolve()
  await early

  const later = application.set('oldPanelStyle', 'compact')
  assert.equal(application.oldPanelStyle, 'compact')
  assert.equal(writes[1].section, 'application')
  assert.deepEqual(structuredClone(writes[1].data), expected)
  writes[1].resolve()
  await later
})

test('failed reads and writes allow retry without losing other stored or edited preferences', async () => {
  const { open, reads, writes } = fixture()
  const application = open('Application')
  const saving = application.set('itemSize', 88)
  reads[0].reject(new Error('read failed'))
  await assert.rejects(saving, /read failed/)
  assert.equal(application.itemSize, 88)
  assert.deepEqual(writes, [])

  const retry = application.set('sysBundle', true)
  reads[1].resolve({ itemSize: 24, listView: true })
  await tick()
  assert.deepEqual(structuredClone(writes[0].data), { listView: true, sysBundle: true, itemSize: 88 })
  writes[0].reject(new Error('write failed'))
  await assert.rejects(retry, /write failed/)
  const next = application.set('sysBundle', false)
  assert.deepEqual(structuredClone(writes[1].data), { listView: true, sysBundle: false, itemSize: 88 })
  writes[1].resolve()
  await next
})

test('legacy record keys cannot replace public methods or the prototype', async () => {
  const { open, reads, writes } = fixture()
  const process = open('Process')
  const prototype = Object.getPrototypeOf(process)
  reads[0].resolve(JSON.parse('{"init":1,"set":false,"constructor":null,"__proto__":{"overridden":true},"legacy":7}'))
  await tick()
  assert.equal(Object.getPrototypeOf(process), prototype)
  assert.equal(process.overridden, undefined)
  assert.equal(process.legacy, 7)
  for (const key of ['init', 'set', 'constructor', '__proto__']) {
    await assert.rejects(process.set(key, null), /reserved/i)
  }
  assert.equal(writes.length, 0)
  assert.equal(Object.getPrototypeOf(process), prototype)
  const reload = process.init()
  reads[1].resolve(null)
  await reload
  const saving = process.set('onlyBundle', true)
  assert.deepEqual(structuredClone(writes[0].data), { onlyBundle: true })
  assert.equal(writes[0].section, 'process')
  writes[0].resolve()
  await saving
})

test('new layout instances own separate default weights', async () => {
  const { open, reads } = fixture()
  const first = open('Layout')
  const second = open('Layout')
  runInAction(() => { first.weights[0] = 50 })
  assert.deepEqual([...second.weights], [30, 70, 30])
  reads.forEach(read => read.resolve(undefined))
  await tick()
})
