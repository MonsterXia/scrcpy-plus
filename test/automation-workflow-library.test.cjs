// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const fs = require('fs-extra')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { folderSubtree, currentHomeProject } = load('src/common/automation/desktopWorkflow.ts')
const { scriptVersion } = load('src/automation/baselineFile.ts')
const Store = load('src/main/lib/JsonFileStore.ts', { 'fs-extra': fs }).default

const script = { version: 1, steps: [{ action: 'assert_app', name: 'org.example' }] }
const groupId = '90fa81b6-83de-428b-8ae6-c3721ae8a990'
const typed = { version: 1, steps: [{ action: 'type', variable: 'input1' }] }
const legacy = [{ name: 'Smoke', script }, { name: '示例', script: typed }]
const list = { command: 'list' }
const invalid = { error: 'INVALID_ARGUMENT' }
const busy = { error: 'BUSY' }
const save = (name, folder = '') => ({ command: 'save', name, folder, script })
const move = (name, folder, newName, destination) => ({ command: 'edit-script', name, folder, newName, destination })
const edit = (id, name, parent = '') => ({ command: 'edit-folder', id, name, parent })

function profile(t, scripts = legacy) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-library-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'phone-workflows.json')
  fs.writeJsonSync(file, { scripts, other: true })
  function open(store = new Store(file)) {
    const desktop = new DesktopWorkflow({ store, recorder: {} })
    return request => desktop.handle(request)
  }
  return { file, open, handle: open() }
}

async function addFolder(handle, name, parent = '') {
  const result = await handle({ command: 'new-folder', name, parent })
  assert.equal(result.error, undefined)
  return result.folders.at(-1).id
}

test('Home only receives project references, including legacy scripts without mappings, and makes no edits', async t => {
  const { file, handle, open } = profile(t, [])
  const home = { command: 'home-projects' }
  assert.deepEqual(await handle(home), { projects: [] })
  const folder = await addFolder(handle, 'Dev')
  const mapped = require('../docs/scrcpy-plus/automation/sp-check-project.json')
  const saveMapped = await handle({ ...save('测试项目', folder), script: mapped, groupId, includeProjects: true })
  const reference = { name: '测试项目', folder, version: scriptVersion(mapped) }
  assert.deepEqual(saveMapped.projects, [reference])
  const { projects } = await handle({ ...save('Input'), script: typed, includeProjects: true })
  assert.deepEqual(projects, [reference, { name: 'Input', folder: '', version: scriptVersion(typed) }])
  const before = fs.readFileSync(file, 'utf8')
  assert.deepEqual(await open()(home), { projects })
  assert.deepEqual((await handle({ ...list, includeProjects: true })).projects, projects)
  assert.deepEqual(await handle({ ...home, includeProjects: true }), invalid)
  assert.deepEqual(await handle({ ...home, script: typed }), invalid)
  assert.deepEqual(await handle({ ...save('Ignored'), includeProjects: 'yes' }), invalid)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('a Home jump requires a unique name in the original folder at the saved revision', async t => {
  const { handle, open } = profile(t, [])
  const home = { command: 'home-projects' }
  const folder = await addFolder(handle, 'Tests')
  const { projects: [entry] } = await handle({ ...save('Smoke', folder), includeProjects: true })
  const current = async () => currentHomeProject((await open()(home)).projects, entry)
  assert.equal(await current(), true)
  await handle(save('Smoke'))
  assert.equal(await current(), false)
  await handle({ command: 'delete', name: 'Smoke', folder })
  assert.equal(await current(), false)
  await handle(move('Smoke', '', 'Smoke', folder))
  assert.equal(await current(), true)
  await handle({ ...save('Smoke', folder), replace: true, script: typed })
  assert.equal(await current(), false)
  await handle({ command: 'delete-folder', id: folder, confirm: true })
  assert.equal(await current(), false)
})

test('flat bilingual profiles upgrade on first folder creation and still load and run after restart', async t => {
  const { file, open, handle } = profile(t)
  const original = fs.readFileSync(file, 'utf8')
  assert.deepEqual(await handle(list), { saved: legacy, folders: [] })
  assert.equal(fs.readFileSync(file, 'utf8'), original)
  const parent = await addFolder(handle, '登录')
  const child = await addFolder(handle, 'Regression', parent)
  const other = await addFolder(handle, 'Other')
  await handle(move('示例', '', 'Text entry', child))
  await handle(move('Smoke', '', '冒烟', parent))
  const moved = await handle(edit(parent, 'Sign in', other))
  assert.deepEqual(moved, {
    saved: [{ name: '冒烟', script, folder: parent }, { name: 'Text entry', script: typed, folder: child }],
    folders: [{ id: parent, name: 'Sign in', parent: other }, { id: child, name: 'Regression', parent }, { id: other, name: 'Other' }],
  })
  assert.deepEqual(fs.readJsonSync(file), {
    scripts: { version: 2, entries: moved.saved, folders: moved.folders }, other: true,
  })
  const restored = await open()(list)
  assert.deepEqual(restored, moved)
  const devices = ['android:fixture']
  const run = fixture(devices, async op => op === 'apps.top' ? { name: 'org.example' } : undefined)
  const { report } = await run.handle({ command: 'run', devices, script: restored.saved[0].script })
  assert.equal(report.passed, true)
  assert.ok(run.calls.some(([op]) => op === 'apps.top'))
})

test('a local group reference follows the project through folder changes and stays outside its script', async t => {
  const { file, handle, open } = profile(t, [])
  const project = require('../docs/scrcpy-plus/automation/sp-check-project.json')
  const linked = { name: 'SP Check', script: project, groupId }
  await handle({ command: 'save', ...linked })
  assert.deepEqual(fs.readJsonSync(file).scripts, [linked])
  const parent = await addFolder(handle, 'Projects')
  const child = await addFolder(handle, 'Tests', parent)
  await handle(move(linked.name, '', '检查', child))
  await handle(edit(child, 'Mobile'))
  const restored = await open()(list)
  assert.deepEqual(restored.saved, [{ ...linked, name: '检查', folder: child }])
  assert.deepEqual(restored.saved[0].script, project)
  await handle(move('检查', child, linked.name, ''))
  await handle({ command: 'delete-folder', id: child, confirm: true })
  await handle({ command: 'delete-folder', id: parent, confirm: true })
  assert.deepEqual(fs.readJsonSync(file).scripts, [linked])

  const next = { ...linked, groupId: '10c4a05d-8d21-4212-9842-57c114215647' }
  await handle({ command: 'save', ...next, replace: true })
  assert.deepEqual((await open()(list)).saved, [next])
  await handle({ command: 'save', name: linked.name, script: project, replace: true })
  assert.deepEqual((await open()(list)).saved, [{ name: linked.name, script: project }])
  await handle({ command: 'save', ...linked, replace: true })
  await handle({ command: 'delete', name: linked.name })
  await handle(save(linked.name))
  assert.deepEqual(fs.readJsonSync(file).scripts, [{ name: linked.name, script }])
})

test('only library entries accept UUID references, never drafts, script contents or connection data', async t => {
  const { file, handle } = profile(t)
  const project = require('../docs/scrcpy-plus/automation/sp-check-project.json')
  const before = fs.readFileSync(file, 'utf8')
  for (const request of [
    ...['Lab', '', groupId + 'x', 1, null, {}].map(groupId => ({ ...save('Check'), groupId })),
    { ...save('Check'), groupConnections: ['android:fixture'] },
    { ...save('Check'), script: { ...project, groupId } },
    { ...save('Check'), script: { ...project, project: { ...project.project, groupId } } },
    { ...move('Smoke', '', 'Renamed', ''), groupId },
    { command: 'save-draft', id: 'pending', script, name: 'Check', groupId },
  ]) assert.deepEqual(await handle(request), invalid)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('names share a namespace per folder and only explicit script replacement overwrites a sibling', async t => {
  const { handle, open } = profile(t)
  const a = await addFolder(handle, 'A')
  const b = await addFolder(handle, 'B', a)
  const c = await addFolder(handle, 'B')
  const snapshot = await handle(save('Smoke', a))
  for (const request of [
    save(' Smoke ', a), { ...save('B', a), replace: true },
    { command: 'new-folder', name: '示例', parent: '' },
    { command: 'new-folder', name: 'B', parent: a },
    move('Smoke', '', 'Smoke', a), move('Smoke', '', 'B', a),
    edit(c, 'A'), edit(c, 'B', a), edit(b, 'Smoke', a),
  ]) assert.deepEqual(await handle(request), busy)
  for (const request of [
    edit(a, 'A', a), edit(a, 'A', b), edit(a, 'A', 'missing'),
    move('Smoke', '', '  ', a), move('Smoke', a, 'OK', 'missing'),
    { ...save('Invalid', a), variables: {} }, { ...save('Invalid', a), script: { ...typed, variables: {} } },
    { ...edit(a, 'A'), script }, { command: 'new-folder', name: 'x'.repeat(65), parent: '' },
  ]) assert.deepEqual(await handle(request), invalid)
  assert.deepEqual(await open()(list), snapshot)
  const result = await handle({ ...save('Smoke', a), replace: true, script: typed })
  assert.deepEqual(result.saved, [...legacy, { name: 'Smoke', folder: a, script: typed }])
  const deleted = await handle({ command: 'delete', name: 'Smoke', folder: a })
  assert.deepEqual(deleted.saved, legacy)
})

test('recursive deletion requires confirmation and removes exactly the previewed subtree', async t => {
  const { handle, open, file } = profile(t)
  const keep = await addFolder(handle, 'Keep')
  const parent = await addFolder(handle, '删除', keep)
  const child = await addFolder(handle, 'Child', parent)
  const leaf = await addFolder(handle, '子目录', child)
  await handle(save('Smoke', keep))
  await handle(save('Smoke', parent))
  const before = await handle(save('Smoke', leaf))
  const preview = folderSubtree(before.folders, parent)
  assert.deepEqual(preview, new Set([parent, child, leaf]))
  assert.deepEqual(before.saved.filter(item => preview.has(item.folder)).map(item => item.folder), [parent, leaf])
  const remove = { command: 'delete-folder', id: parent }
  assert.deepEqual(await handle(remove), invalid)
  assert.deepEqual(await handle({ ...remove, confirm: false }), invalid)
  assert.deepEqual(await open()(list), before)
  const after = await handle({ ...remove, confirm: true })
  assert.deepEqual(after, {
    folders: [{ id: keep, name: 'Keep' }], saved: [...legacy, { name: 'Smoke', script, folder: keep }],
  })
  assert.deepEqual(await open()(list), after)
  assert.deepEqual(await handle({ ...remove, confirm: true }), { error: 'NOT_FOUND' })
  assert.deepEqual(await handle({ command: 'delete-folder', id: keep, confirm: true }), { saved: legacy, folders: [] })
  assert.deepEqual(fs.readJsonSync(file), { scripts: legacy, other: true })
})

test('the original 30-script limit spans folders but allows organizing and replacing a full library', async t => {
  const entries = Array.from({ length: 30 }, (_, index) => ({ name: String(index), script }))
  const { handle, open } = profile(t, entries)
  const folder = await addFolder(handle, 'Full')
  assert.deepEqual(await handle(save('Extra', folder)), invalid)
  assert.equal((await handle(move('0', '', 'Moved', folder))).saved.length, 30)
  assert.deepEqual(await handle(save('0')), invalid)
  const replaced = await handle({ ...save('Moved', folder), script: typed, replace: true })
  assert.deepEqual(replaced.saved[0], { name: 'Moved', folder, script: typed })
  assert.equal(replaced.saved.length, 30)
  assert.deepEqual(await open()(list), replaced)
})

test('failed atomic replacement preserves both the live library and disk, even during migration', async t => {
  const { file, open, handle } = profile(t)
  const FailingStore = load('src/main/lib/JsonFileStore.ts', {
    'fs-extra': { ...fs, renameSync() { throw Error(file) } },
  }).default
  async function fail(request) {
    const before = fs.readFileSync(file, 'utf8')
    const broken = open(new FailingStore(file))
    assert.deepEqual(await broken(request), { error: 'INTERNAL' })
    assert.equal(fs.readFileSync(file, 'utf8'), before)
    assert.deepEqual(await broken(list), await open()(list))
    assert.deepEqual(fs.readdirSync(path.dirname(file)), [path.basename(file)])
  }
  await fail({ command: 'new-folder', name: '中文', parent: '' })
  const id = await addFolder(handle, 'English')
  await handle(move('Smoke', '', '测试', id))
  await fail(edit(id, '新名称'))
  await fail(move('测试', id, 'Smoke', ''))
  await fail({ command: 'delete-folder', id, confirm: true })
  await fail(save('Extra', id))
})

test('an unreadable or malformed library cannot be replaced by partial or empty data', async t => {
  const { open } = profile(t)
  const unavailable = open({ get: () => [], getForUpdate() { throw Error('unavailable') }, set: assert.fail })
  assert.deepEqual(await unavailable(save('Test')), { error: 'INTERNAL' })
  for (const scripts of [
    { version: 3, folders: [], entries: [] },
    { version: 2, folders: [{ id: 'a', name: 'A', parent: 'a' }], entries: [] },
    { version: 2, folders: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }], entries: [] },
    { version: 2, folders: [], entries: [{ name: 'Lost', script, folder: 'other' }] },
    [{ name: 'Invalid reference', script, groupId: 'Pair' }],
    [{ name: 'Invalid', script: { version: 1, steps: [] } }],
  ]) {
    const { handle, file } = profile(t, scripts)
    assert.deepEqual(await handle(save('Test')), invalid)
    assert.deepEqual(fs.readJsonSync(file).scripts, scripts)
  }
})
