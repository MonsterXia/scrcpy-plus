// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { parseDataset, datasetMatches } = load('src/common/automation/projectDataset.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { selectScripts } = load('src/main/automation/projectFiles.ts')
const { importScripts } = load('src/main/automation/workflowLibrary.ts')

const profile = { id: randomUUID(), name: 'Dev', apps: { shop: { android: 'demo.shop' } } }
const dataset = {
  id: randomUUID(), name: 'Cart', sensitive: ['token'],
  rows: [{ name: 'First', values: { sku: 'fixture-a' } }, { name: 'Second', values: { sku: 'fixture-b' } }],
}
const linked = { ...profile, groupId: randomUUID(), datasetId: dataset.id }
const list = { command: 'environment-list' }
const create = { command: 'environment-save', environment: linked, previous: profile, dataset }
const invalid = { error: 'INVALID_ARGUMENT' }
const service = store => new DesktopWorkflow({ store, recorder: {}, call: assert.fail })

test('a local dataset snapshots ordinary values and matches exactly the declared variable names', () => {
  const raw = structuredClone(dataset)
  const parsed = parseDataset(raw)
  raw.sensitive.length = 0
  raw.rows[1].values.sku = 'edited'
  assert.deepEqual(parsed, dataset)
  assert.equal(datasetMatches(parsed, ['token', 'sku']), true)
  assert.equal(datasetMatches(parsed, ['sku', 'token']), true)
  for (const names of [['other', 'sku'], ['sku'], ['sku', 'sku'], ['sku', 'token', 'extra']])
    assert.equal(datasetMatches(parsed, names), false)
  const secretOnly = parseDataset({ ...dataset, rows: [{ name: 'A', values: {} }] })
  assert.equal(datasetMatches(secretOnly, ['token']), true)
  assert.equal(datasetMatches(parseDataset({ ...dataset, sensitive: [] }), ['sku']), true)
})

test('reject secrets, malformed rows and inconsistent columns before writing, without echoing input', async () => {
  const [first] = dataset.rows
  const secret = 'private-never-store'
  const store = new Map([['environments', [profile]]])
  const app = service(store)
  for (const patch of [
    { id: 'x' }, { name: ' ' }, { name: 'a'.repeat(65) }, { values: { token: secret } },
    { sensitive: ['sku'] }, { sensitive: ['token', 'token'] }, { sensitive: ['constructor'] },
    { rows: [] }, { rows: Array.from({ length: 9 }, (_, i) => ({ ...first, name: String(i) })) },
    { rows: [first, { ...first, name: ' First ' }] }, { rows: [{ ...first, name: 'a'.repeat(49) }] },
    { rows: [{ ...first, values: { sku: 'a', token: secret } }] }, { rows: [{ ...first, secret }] },
    { rows: [first, { name: 'Second', values: { other: 'b' } }] },
    { rows: [first, { name: 'Second', values: { sku: 'b', extra: 'c' } }] },
    ...['', true, 'a\0', 'x'.repeat(16385)].map(sku => ({ rows: [{ ...first, values: { sku } }] })),
  ]) assert.deepEqual(await app.handle({ ...create, dataset: { ...dataset, ...patch } }), invalid)
  for (const patch of [{ datasetId: 'bad' }, { groupId: 1 }, { datasetId: randomUUID() }, { variables: { token: secret } }])
    assert.deepEqual(await app.handle({ ...create, environment: { ...linked, ...patch } }), invalid)
  assert.deepEqual(await app.handle({ ...create, token: secret }), invalid)
  assert.deepEqual(await app.handle({ ...create, dataset: undefined }), invalid)
  assert.deepEqual([...store], [['environments', [profile]]])
})

test('bound the stored UTF-8 payload as well as the row, cell and variable counts', () => {
  const columns = Array.from({ length: 100 }, (_, i) => 'item' + i)
  const row = { name: 'A', values: {} }
  assert.equal(parseDataset({ ...dataset, sensitive: columns, rows: [row] }).sensitive.length, 100)
  assert.throws(() => parseDataset({ ...dataset, sensitive: columns, rows: dataset.rows }))
  const values = Object.fromEntries(columns.slice(0, 32).map(name => [name, '测'.repeat(16384)]))
  assert.throws(() => parseDataset({ ...dataset, rows: [{ ...row, values }] }))
})

test('an unreadable local catalog cannot silently rebind a duplicate name or overwrite existing data', async () => {
  for (const datasets of [
    [dataset, { ...dataset, name: 'Duplicate ID' }],
    [dataset, { ...dataset, id: randomUUID() }],
    [{ ...dataset, rows: null }],
  ]) {
    const entry = { version: 2, profiles: [profile], datasets }
    const store = new Map([['environments', structuredClone(entry)]])
    assert.deepEqual(await service(store).handle(list), invalid)
    assert.deepEqual(await service(store).handle(create), invalid)
    assert.deepEqual(store.get('environments'), entry)
  }
})

test('a single commit links the new immutable dataset and the local group, without stale or partial writes', async () => {
  const store = new Map([['environments', [profile]]])
  let fail = true
  const writes = []
  const app = service({
    getForUpdate: key => store.get(key),
    set(key, value) {
      if (fail) throw Error('write failed')
      writes.push(key)
      store.set(key, structuredClone(value))
    },
  })
  assert.deepEqual(await app.handle(list), { environments: [profile], datasets: [] })
  assert.deepEqual(await app.handle(create), { error: 'INTERNAL' })
  assert.deepEqual(await app.handle(list), { environments: [profile], datasets: [] })
  fail = false
  const expected = { environments: [linked], datasets: [dataset] }
  assert.deepEqual(await app.handle(create), expected)
  assert.deepEqual(await service(store).handle(list), expected)
  assert.deepEqual(await app.handle(create), { error: 'BUSY' })
  for (const patch of [{ id: randomUUID() }, { name: 'Another' }])
    assert.deepEqual(await app.handle({
      ...create, previous: linked, environment: { ...linked, datasetId: patch.id ?? dataset.id },
      dataset: { ...dataset, ...patch },
    }), { error: 'BUSY' })
  assert.deepEqual(writes, ['environments'])
  const second = { ...linked, id: randomUUID(), name: 'Staging' }
  assert.deepEqual(await app.handle({ command: 'environment-save', environment: second }),
    { environments: [linked, second], datasets: [dataset] })
})

test('missing dataset references can be rebound and imported scripts never carry local groups or rows', async () => {
  const script = { version: 1, project: { apps: profile.apps }, steps: [
    { action: 'type', variable: 'sku' }, { action: 'type', variable: 'token' },
  ] }
  const store = new Map([['environments', [profile]]])
  const app = service(store)
  await app.handle(create)
  const { saved } = await app.handle({ command: 'save', name: 'Purchase', script })
  const preview = selectScripts(saved, '', [{ name: 'Purchase', mappings: true }])
  assert.doesNotMatch(JSON.stringify(preview), /datasetId|groupId|fixture-a|sensitive/)
  const other = new Map()
  const imported = { ...JSON.parse(preview.scripts[0].text), project: JSON.parse(preview.manifest).scripts[0].project }
  importScripts(other, '', ['Purchase'], [{ name: 'Purchase', script: imported }])
  assert.deepEqual(other.get('scripts'), [{ name: 'Purchase', script }])
  assert.deepEqual(await service(other).handle(list), { environments: [], datasets: [] })
  store.get('environments').datasets = []
  assert.deepEqual(await app.handle(list), { environments: [linked], datasets: [] })
  assert.deepEqual(await app.handle({ ...create, previous: linked, dataset: undefined }), invalid)
  assert.deepEqual(await app.handle({ command: 'environment-save', environment: profile, previous: linked }),
    { environments: [profile], datasets: [] })
})
