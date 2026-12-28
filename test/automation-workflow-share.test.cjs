// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')

const project = { apps: { shop: { ios: 'app.demo.shop', android: 'app.demo.pay' } } }
const checkout = { version: 1, project, steps: [
  { action: 'open_app', app: 'shop' }, { action: 'type', variable: 'email' },
  { action: 'assert_app', app: 'shop' },
] }
const welcome = { version: 1, steps: [{ action: 'assert_text', text: '订单已提交' }] }
const catalog = [{ name: '购物车', script: checkout }, { name: 'Login', script: welcome }]
const preview = { command: 'project-preview-export', folder: '', scripts: [
  { name: '购物车', mappings: true }, { name: 'Login', mappings: false },
] }
const read = { command: 'project-preview-import' }
const invalid = { error: 'INVALID_ARGUMENT' }

async function fixture(t, initial = catalog) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-plus-share-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const dialog = { filePaths: [root], canceled: false }
  const calls = []
  const parent = { isDestroyed: () => false }
  const { workflowFiles } = load('src/main/automation/workflowFiles.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => parent },
      dialog: { showOpenDialog: async (win, opts) => {
        assert.equal(win, parent)
        calls.push(opts.properties)
        return dialog
      } },
    },
  })
  const disk = new Map([['scripts', structuredClone(initial)], ['variables', { email: 'private-binding' }]])
  const writes = []
  const devices = []
  const app = new DesktopWorkflow({
    recorder: { finish() {} },
    call: async op => { devices.push(op); assert.fail('Unexpected ' + op) },
    store: {
      get: key => disk.get(key),
      set(key, value) { writes.push(key); disk.set(key, structuredClone(value)) },
    },
  })
  t.after(() => assert.deepEqual(devices, []))
  const handle = (request, owner = () => {}) => app.handle(structuredClone(request), undefined, workflowFiles({}, owner))
  const save = id => handle({ command: 'project-save-export', id })
  const receive = (id, names, folder = '') => handle({ command: 'project-save-import', id, names, folder })
  const directory = path.join(root, 'scrcpy-plus-project')
  const manifest = path.join(directory, 'project.json')
  return { root, handle, save, receive, app, directory, manifest, dialog, disk, writes, calls }
}

test('project review binds exact files, strips local state and imports into an empty library only on confirmation', async t => {
  const exporter = await fixture(t)
  const source = await exporter.handle(preview)
  assert.ok(source.projectPreview, JSON.stringify(source))
  const { id, manifest, scripts } = source.projectPreview
  assert.deepEqual(scripts.map(s => s.name), ['Login', '购物车'])
  assert.deepEqual(await fs.readdir(exporter.root), [])
  assert.deepEqual(exporter.calls, [])
  const index = JSON.parse(manifest)
  assert.equal(index.version, 1)
  assert.equal(index.scripts[0].project, undefined)
  assert.deepEqual(index.scripts[1].project, project)
  assert.doesNotMatch(JSON.stringify(source), /private-binding|deviceKey|signature|captureFailures|groupId/)
  assert.deepEqual(await exporter.handle({ command: 'project-save-export', id, path: exporter.root }), invalid)
  assert.deepEqual(await exporter.save('wrong'), invalid)
  assert.deepEqual(await exporter.save(id), { exportStatus: 'saved' })
  assert.deepEqual(await exporter.save(id), invalid)
  assert.deepEqual(exporter.writes, [])
  assert.deepEqual(exporter.calls, [['openDirectory', 'createDirectory']])
  assert.equal(await fs.readFile(exporter.manifest, 'utf8'), manifest)
  for (const [i, row] of scripts.entries()) {
    assert.equal(row.file, index.scripts[i].file)
    assert.match(row.file, /^scripts\/[a-z0-9_-]+\.json$/)
    const text = await fs.readFile(path.join(exporter.directory, row.file), 'utf8')
    assert.equal(text, row.text)
    assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['steps', 'version'])
    assert.ok(text.endsWith('\n'))
  }

  const importer = await fixture(t, [])
  importer.dialog.filePaths = [exporter.manifest]
  const result = await importer.handle(read)
  assert.deepEqual(importer.calls, [['openFile']])
  assert.deepEqual(importer.writes, [])
  assert.deepEqual(result.projectPreview.scripts, scripts)
  const token = result.projectPreview.id
  // A later filesystem edit must not change the approved snapshot.
  await fs.writeFile(exporter.manifest, '{}')
  await fs.writeFile(path.join(exporter.directory, scripts[0].file), '{}')
  const output = await importer.receive(token, scripts.map(s => s.name))
  assert.deepEqual(output.saved, [catalog[1], catalog[0]])
  assert.deepEqual(importer.writes, ['scripts'])
  assert.deepEqual(await importer.receive(token, ['extra', 'copy']), invalid)
  assert.deepEqual((await importer.handle({ command: 'list' })).saved, output.saved)
})

test('only explicitly selected mappings and scripts are portable, with stable diffs per script', async t => {
  const a = await fixture(t)
  const other = structuredClone([...catalog].reverse())
  other[1].script.project.apps.shop = { android: 'app.demo.pay', ios: 'app.demo.shop' }
  other[0].script.steps[0].text = '订单已支付'
  const b = await fixture(t, other)
  const first = (await a.handle(preview)).projectPreview
  const next = (await b.handle({ ...preview, scripts: [...preview.scripts].reverse() })).projectPreview
  assert.equal(first.manifest, next.manifest)
  assert.deepEqual(first.scripts[1], next.scripts[1])
  assert.equal(first.scripts[0].file, next.scripts[0].file)
  assert.notEqual(first.scripts[0].text, next.scripts[0].text)
  const selected = (await a.handle({ ...preview, scripts: [{ name: '购物车', mappings: false }] })).projectPreview
  assert.equal(selected.scripts.length, 1)
  assert.doesNotMatch(JSON.stringify(selected), /app\.demo|Login|订单已提交/)
  assert.match(selected.scripts[0].text, /"variable": "email"/)
  assert.deepEqual(await a.save(first.id), invalid)
  assert.deepEqual(await a.handle({ command: 'project-discard', id: selected.id }), {})
  assert.deepEqual(await a.save(selected.id), invalid)
})

async function exported(t) {
  const f = await fixture(t)
  const result = (await f.handle(preview)).projectPreview
  assert.deepEqual(await f.save(result.id), { exportStatus: 'saved' })
  f.dialog.filePaths = [f.manifest]
  const data = JSON.parse(result.manifest)
  return { ...f, data, file: path.join(f.directory, data.scripts[0].file) }
}

test('invalid references, paths, schemas and corrupted files cannot be staged or partially imported', async t => {
  const f = await exported(t)
  const [entry, other] = f.data.scripts
  const manifest = (...scripts) => ({ version: 1, scripts })
  const rejected = async data => {
    await fs.writeFile(f.manifest, JSON.stringify(data))
    assert.deepEqual(await f.handle(read), invalid)
  }
  for (const file of ['../a.json', 'scripts/../project.json', '/tmp/test.json', 'C:/test.json', '\\\\server\\remote',
    'scripts\\flow-a.json', 'scripts//flow-a.json', 'scripts/flow-a.json:stream', 'scripts/flow-a.json\n',
    'scripts/flow-absent.json', 'scripts/flow-%2e%2e.json']) {
    await rejected(manifest({ ...entry, file }))
  }
  for (const data of [
    null, [], {}, { ...f.data, version: 2 }, { ...f.data, deviceKey: 'private' }, manifest(),
    manifest(other, entry, { ...other, name: 'copy' }), manifest(other, { ...entry, name: other.name }),
    manifest({ ...entry, project: { apps: {}, signing: 'secret' } }), manifest({ ...entry, name: ' ' }),
    manifest({ ...entry, variables: {} }), manifest({ ...entry, groupId: 'private' }),
    manifest({ ...entry, project: { apps: { store: { android: 'invalid' } } } }),
  ]) await rejected(data)
  await fs.writeFile(f.manifest, JSON.stringify(f.data))
  for (const data of [
    '{', Buffer.from([0xc0, 0xff]), Buffer.alloc(1024 * 1024 + 1, 32),
    ...[{ ...welcome, version: 2 }, checkout, { ...welcome, variables: {} }, { ...welcome, steps: [] },
      { version: 1, steps: [{ action: 'install' }] }].map(item => JSON.stringify(item)),
  ]) {
    await fs.writeFile(f.file, data)
    assert.deepEqual(await f.handle(read), invalid)
  }
  assert.deepEqual(f.writes, [])
})

test('reject hard links, symbolic links and a redirected scripts directory', async t => {
  const f = await exported(t)
  const outside = path.join(f.root, 'outside.json')
  await fs.link(f.file, outside)
  assert.deepEqual(await f.handle(read), invalid)
  await fs.unlink(outside)
  if (process.platform !== 'win32') {
    await fs.rename(f.file, outside)
    await fs.symlink(outside, f.file)
    assert.deepEqual(await f.handle(read), invalid)
    await fs.unlink(f.file)
    await fs.rename(outside, f.file)
  }
  const scripts = path.join(f.directory, 'scripts')
  const moved = path.join(f.root, 'outside')
  await fs.rename(scripts, moved)
  await fs.symlink(moved, scripts, process.platform === 'win32' ? 'junction' : 'dir')
  assert.deepEqual(await f.handle(read), invalid)
  assert.deepEqual(f.writes, [])
})

test('local names are reviewed, rechecked on commit and never overwritten, including folders', async t => {
  const f = await exported(t)
  const { id } = (await f.handle(read)).projectPreview
  const busy = { error: 'BUSY' }
  assert.deepEqual(await f.receive(id, ['Login', 'B']), busy)
  assert.deepEqual(await f.receive(id, ['A', ' A ']), busy)
  assert.deepEqual(await f.receive(id, ['A']), invalid)
  assert.deepEqual(await f.receive(id, ['A', 'B'], 'absent'), invalid)
  assert.deepEqual(await f.save(id), invalid)
  assert.deepEqual(await f.handle({ command: 'project-save-import', id, folder: '', names: ['A', 'B'], replace: true }), invalid)
  assert.deepEqual(f.writes, [])
  const { folders } = await f.handle({ command: 'new-folder', name: 'A', parent: '' })
  assert.deepEqual(await f.receive(id, ['A', 'B']), busy)
  assert.deepEqual(f.writes, ['scripts'])
  const { saved } = await f.receive(id, ['A', '购物车'], folders[0].id)
  assert.deepEqual(saved.slice(0, 2), catalog)
  assert.deepEqual(saved.slice(2).map(s => [s.name, s.folder]), [['A', folders[0].id], ['购物车', folders[0].id]])
  assert.deepEqual(f.writes, ['scripts', 'scripts'])
})

test('review cannot be reused across windows, redirected, duplicated, or applied above capacity', async t => {
  const f = await exported(t)
  const { id } = (await f.handle(read)).projectPreview
  f.disk.set('scripts', Array.from({ length: 29 }, (_, i) => ({ name: String(i), script: welcome })))
  assert.deepEqual(await f.receive(id, ['A', 'B']), invalid)
  assert.deepEqual(f.writes, [])
  f.app.reset()
  f.disk.set('scripts', [])
  assert.deepEqual(await f.receive(id, ['A', 'B']), invalid)
  const pending = f.handle(read)
  assert.deepEqual(await f.handle(read), { error: 'BUSY' })
  f.app.reset()
  assert.deepEqual(await pending, invalid)
  assert.deepEqual(await f.handle({ ...read, path: f.manifest }), invalid)
  assert.deepEqual(await f.handle(read, () => { throw Error('outdated window') }), { error: 'INTERNAL' })
  f.dialog.canceled = true
  assert.deepEqual(await f.handle(read), {})
  assert.deepEqual(f.writes, [])
})

test('cancel and owner change cannot publish partial exports, and existing output is preserved', async t => {
  const f = await fixture(t)
  for (const scripts of [[], [preview.scripts[0], preview.scripts[0]], [{ name: 'Login' }],
    [{ name: 'Login', mappings: false, folder: '' }], [{ name: 'missing', mappings: true }]]) {
    assert.deepEqual(await f.handle({ ...preview, scripts }), invalid)
  }
  const { id } = (await f.handle(preview)).projectPreview
  f.dialog.canceled = true
  assert.deepEqual(await f.save(id), { exportStatus: 'cancelled' })
  f.dialog.canceled = false
  let count = 0
  assert.deepEqual(await f.handle({ command: 'project-save-export', id }, () => {
    if (++count === 4) f.app.reset()
  }), invalid)
  assert.deepEqual(await fs.readdir(f.root), [])
  const token = (await f.handle(preview)).projectPreview.id
  await fs.mkdir(f.directory)
  await fs.writeFile(f.manifest, 'prior')
  assert.deepEqual(await f.save(token), { error: 'BUSY' })
  assert.equal(await fs.readFile(f.manifest, 'utf8'), 'prior')
  assert.deepEqual(await fs.readdir(f.directory), ['project.json'])
})

test('exclude typed identities, host paths and private keys from portable literals without breaking resource IDs', async t => {
  const f = await fixture(t)
  const stage = async step => {
    f.disk.set('scripts', [{ name: 'Login', script: { version: 1, steps: [step] } }])
    return await f.handle({ ...preview, scripts: [preview.scripts[1]] })
  }
  for (const text of [
    'ios:test', 'android:sample', 'harmony:sample', 'C:\\Users\\test', '记录在D:/Downloads/app',
    '位置：/Users/demo/file', 'path:/home/demo/file', 'test(/var/tmp/item)', '位置：\\server\\test',
    '/home/test', 'file:///Users/test', '//server/share', '\\\\server\\test', '-----BEGIN PRIVATE KEY-----',
  ]) assert.deepEqual(await stage({ action: 'assert_text', text }), invalid, text)
  for (const step of [
    { action: 'tap', resourceId: 'app.demo:id/button1' },
    { action: 'tap', resourceId: 'com.android:id/button2' },
    { action: 'assert_text', text: '日期 / 时间' },
    { action: 'assert_text', text: 'https://example.org/example' },
  ]) assert.ok((await stage(step)).projectPreview, JSON.stringify(step))
})

test('the checked-in portable example imports into an empty profile and requires fresh bindings before running', async t => {
  const f = await fixture(t, [])
  f.disk.clear()
  const example = path.join(__dirname, '..', 'docs', 'scrcpy-plus', 'automation', 'scrcpy-plus-project')
  f.dialog.filePaths = [path.join(example, 'project.json')]
  const { projectPreview } = await f.handle(read)
  assert.ok(projectPreview)
  assert.deepEqual(f.writes, [])
  const rows = projectPreview.scripts
  assert.deepEqual(rows.map(row => row.name), ['Portable check'])
  const saved = await f.receive(projectPreview.id, rows.map(row => row.name))
  assert.deepEqual(f.writes, ['scripts'])
  const { script } = saved.saved[0]
  assert.equal(script.project.apps.demo.android, 'com.example.app')
  assert.equal(script.project.controls.next.ios.label, 'Continue')
  assert.deepEqual(script.steps, [
    { action: 'assert_app', app: 'demo', platform: 'android' },
    { action: 'type', variable: 'input1', platform: 'android' },
  ])
  const repeat = (await f.handle({ ...preview, scripts: [{ name: 'Portable check', mappings: true }] })).projectPreview
  for (const row of [{ file: 'project.json', text: repeat.manifest }, ...repeat.scripts]) {
    const source = await fs.readFile(path.join(example, row.file), 'utf8')
    assert.equal(source.replaceAll('\r\n', '\n'), row.text)
  }

  const run = require('./helpers/workflow-fixture.cjs')
  const destination = 'android:second-machine'
  const runner = run([destination], async (op, key, params) => {
    if (op === 'apps.top') return { name: 'com.example.app' }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 1080, height: 2400 },
      bytes: Buffer.from('<hierarchy><node text="Demo" bounds="[0,0][1080,2400]"/></hierarchy>'),
    }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'new', width: 1080, height: 2400, stale: false }, bytes: Uint8Array.of(1),
    }
    if (op === 'input.text') {
      assert.equal(key, destination)
      assert.equal(params.text, 'provided-on-importer')
      return { observationToken: 'typed' }
    }
  })
  runner.devices[0].capabilities = Object.fromEntries(
    ['sessions.start', 'apps.top', 'screen.capture', 'layout.dump', 'input.text'].map(op => [op, { supported: true, available: true }]),
  )
  const request = { command: 'run', devices: [destination], script }
  assert.deepEqual(await runner.handle(request), invalid)
  assert.deepEqual(runner.calls, [])
  const { report } = await runner.handle({ ...request, variables: { input1: 'provided-on-importer' } })
  assert.equal(report.passed, true, JSON.stringify(report))
  assert.deepEqual(runner.calls.filter(([op]) => op === 'input.text'), [['input.text', destination]])
  assert.doesNotMatch(JSON.stringify(report), /provided-on-importer/)
})

test('a lost window at manifest open or close rolls back the entire export', async t => {
  for (const phase of ['open', 'close']) {
    const f = await fixture(t)
    let closed = false
    let wrote = false
    const { writeProject } = load('src/main/automation/projectFiles.ts', {
      'node:fs/promises': {
        ...fs,
        async open(file, ...args) {
          const handle = await fs.open(file, ...args)
          if (path.basename(file) !== 'project.json') return handle
          if (phase === 'open') closed = true
          return {
            stat: options => handle.stat(options),
            writeFile(data) { wrote = true; return handle.writeFile(data) },
            sync: () => handle.sync(),
            async close() { await handle.close(); closed = true },
          }
        },
      },
    })
    const data = (await f.handle(preview)).projectPreview
    await assert.rejects(writeProject(f.root, data, () => {
      if (closed) throw Error('Window closed')
    }), /Window closed/)
    assert.equal(wrote, phase === 'close')
    assert.deepEqual(await fs.readdir(f.root), [])
  }
})

test('failed export never rolls back a replacement file at a path it wrote earlier', async t => {
  const f = await fixture(t)
  const data = (await f.handle(preview)).projectPreview
  const first = path.join(f.directory, data.scripts[0].file)
  const moved = path.join(f.root, 'original')
  const { writeProject } = load('src/main/automation/projectFiles.ts', {
    'node:fs/promises': {
      ...fs,
      async open(file, ...args) {
        if (path.basename(file) === 'project.json') {
          await fs.rename(first, moved)
          await fs.writeFile(first, 'unrelated file', { flag: 'wx' })
          throw Error('I/O interrupted')
        }
        return fs.open(file, ...args)
      },
    },
  })
  await assert.rejects(writeProject(f.root, data, () => {}), /I\/O interrupted/)
  assert.equal(await fs.readFile(first, 'utf8'), 'unrelated file')
  assert.deepEqual(await fs.readdir(path.dirname(first)), [path.basename(first)])
  await assert.rejects(fs.stat(f.manifest), { code: 'ENOENT' })
})
