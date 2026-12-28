// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { runCli } = load('src/cli/index.ts')

const script = { version: 1, steps: [
  { action: 'type', variable: 'input1' },
  { action: 'assert_text', text: '欢迎' },
] }
const save = { command: 'export-file', script }
const read = { command: 'import-file' }
const invalid = { error: 'INVALID_ARGUMENT' }

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-files-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, '脚本.JSON')
  const parent = { isDestroyed: () => false }
  const calls = []
  const selection = { filePath: file, filePaths: [file], canceled: false }
  const choose = async (window, options) => {
    assert.equal(window, parent)
    assert.deepEqual(options.filters[0].extensions, ['json'])
    calls.push(options)
    return selection
  }
  const { workflowFiles } = load('src/main/automation/workflowFiles.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => parent },
      dialog: { showOpenDialog: choose, showSaveDialog: choose },
    },
  })
  // No service, device, script library or runtime bindings are available.
  function desktop(checkOwner = () => {}) {
    const flows = new DesktopWorkflow({ recorder: {} })
    const files = workflowFiles({}, checkOwner)
    return request => flows.handle(request, undefined, files)
  }
  return { dir, file, selection, calls, desktop, handle: desktop() }
}

test('export and re-open preserve assigned platforms and omitted scopes without changing step numbers', async t => {
  const { handle, desktop } = await fixture(t)
  const scoped = { version: 1, steps: [
    { action: 'tap', label: 'Continue', delayMs: 25, platform: 'android' },
    { action: 'pause', ms: 25 },
    { action: 'assert_app', name: 'test.app', platform: 'ios' },
    { action: 'assert_text', text: 'Ready', platform: 'harmony' },
  ] }
  assert.deepEqual(await handle({ command: 'export-file', script: scoped }), { exportStatus: 'saved' })
  assert.deepEqual(await desktop()(read), { imported: scoped })
})

test('a project keeps its platform mappings across desktop export and fresh-profile import', async t => {
  const { file, handle, desktop } = await fixture(t)
  const script = require('../docs/scrcpy-plus/automation/sp-check-project.json')
  assert.deepEqual(await handle({ command: 'export-file', script }), { exportStatus: 'saved' })
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), script)
  assert.deepEqual(await desktop()(read), { imported: script })
})

test('a reproduction is a standalone JSON file with no sidecar, imported and validated offline', async t => {
  const { file, dir, handle, desktop } = await fixture(t)
  const reproduction = {
    issueId: '5eb76774-bac3-44c6-a538-6f305bd38604', platform: 'android',
    total: 3, indices: [1, 3], uncertain: true,
  }
  const reviewed = { ...script, reproduction }
  assert.deepEqual(await handle({ command: 'export-file', script: reviewed }), { exportStatus: 'saved' })
  assert.deepEqual(await fs.readdir(dir), [path.basename(file)])
  assert.deepEqual(await desktop()(read), { imported: reviewed })
  let output = ''
  const result = await runCli(['workflow', 'validate', '--file', file, '--profile', dir, '--json'], {
    signal: new AbortController().signal, stdout: s => { output += s }, stderr: assert.fail,
  })
  assert.equal(result, 0)
  assert.deepEqual(JSON.parse(output).data, { version: 1, steps: 2, variables: ['input1'] })
  await fs.writeFile(file, JSON.stringify({ ...reviewed, reproduction: { ...reproduction, input: 'private' } }))
  assert.deepEqual(await desktop()(read), invalid)
})

test('one desktop file previews in a fresh profile and passes CLI and MCP validation offline', async t => {
  const { dir, file, handle, desktop, calls } = await fixture(t)
  assert.deepEqual(await handle(save), { exportStatus: 'saved' })
  const recording = JSON.parse(await fs.readFile(file, 'utf8'))
  assert.deepEqual(recording, script)
  assert.deepEqual(await desktop()(read), { imported: script })
  assert.deepEqual(calls[1].properties, ['openFile'])
  const signal = new AbortController().signal
  let output = ''
  const code = await runCli(['workflow', 'validate', '--file', file, '--profile', dir, '--json'], {
    signal, stdout: value => { output += value }, stderr: assert.fail,
  })
  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(output).data, { version: 1, steps: 2, variables: ['input1'] })

  // phone_replay validates the whole request before attempting to start the service.
  let starts = 0
  const boundary = new Error('Validated, stop before service startup')
  const mcp = new PhoneAutomation(assert.fail, {
    mode: 'automation', platforms: ['android'], allow: ['view', 'input'],
  }, assert.fail, async () => { starts++; throw boundary })
  t.after(() => mcp.close())
  const replay = variables => mcp.run('phone_replay', {
    devices: ['android:fixture'], recording, variables,
  }, undefined, signal)
  await assert.rejects(replay({}), { code: 'INVALID_ARGUMENT' })
  assert.equal(starts, 0)
  await assert.rejects(replay({ input1: 'example' }), error => error === boundary)
  assert.equal(starts, 1)
})

test('file IPC rejects paths, bindings, screenshots, transient IDs and malformed steps before saving', async t => {
  const { calls, handle, dir } = await fixture(t)
  for (const request of [
    { ...read, path: 'private.json' }, { ...save, filePath: 'private.json' },
    { ...save, variables: { input1: 'example' } },
    { ...save, script: { ...script, device: 'android:fixture' } },
    { ...save, script: { ...script, screenshot: 'image' } },
    { ...save, script: { version: 1, steps: [{ action: 'tap', id: 1 }] } },
    { ...save, script: { version: 1, steps: [{ action: 'type', variable: 'constructor' }] } },
  ]) assert.deepEqual(await handle(request), invalid)
  assert.equal(calls.length, 0)
  assert.deepEqual(await fs.readdir(dir), [])
})

test('offline import validates UTF-8, byte and step limits, JSON version, steps and variables', async t => {
  const { handle, file, selection } = await fixture(t)
  const limit = 1024 * 1024
  const source = Buffer.from(JSON.stringify(script))
  const padded = Buffer.concat([source, Buffer.alloc(limit - source.length, 32)])
  await fs.writeFile(file, padded)
  assert.deepEqual(await handle(read), { imported: script })
  for (const body of [
    Buffer.concat([padded, Buffer.from(' ')]),
    Buffer.from('{"version":1,"steps":[{"action":"assert_text","text":"\xff"}]}', 'latin1'),
    '{', '{"version":2,"steps":[{"action":"observe"}]}', '{"version":1,"steps":[]}',
    JSON.stringify({ version: 1, steps: Array(101).fill({ action: 'observe' }) }),
    JSON.stringify({ version: 1, steps: [{ action: 'type', variable: 'not a variable' }] }),
    JSON.stringify({ version: 1, steps: [{ action: 'tap', x: 2, y: 0 }] }),
    JSON.stringify({ ...script, variables: { input1: 'example' } }),
  ]) {
    await fs.writeFile(file, body)
    assert.deepEqual(await handle(read), invalid)
  }
  selection.filePaths = [file, file]
  assert.deepEqual(await handle(read), invalid)
  selection.filePaths = [file + '.txt']
  assert.deepEqual(await handle(read), invalid)
})

test('cancellation, stale ownership, I/O errors and competing saves never disclose paths or overwrite files', async t => {
  const { handle, file, dir, desktop, selection } = await fixture(t)
  selection.canceled = true
  assert.deepEqual(await handle(read), {})
  assert.deepEqual(await handle(save), { exportStatus: 'cancelled' })
  selection.canceled = false
  const stale = desktop(() => { throw Error(file) })
  assert.deepEqual(await stale(save), { error: 'INTERNAL' })
  assert.deepEqual(await handle(read), { error: 'INTERNAL' })
  selection.filePath = file + '.exe'
  assert.deepEqual(await handle(save), invalid)
  selection.filePath = file
  assert.deepEqual(await fs.readdir(dir), [])
  const other = { version: 1, steps: [{ action: 'observe' }] }
  const results = await Promise.all([handle(save), desktop()({ ...save, script: other })])
  const firstWon = results[0].exportStatus === 'saved'
  assert.deepEqual(results[firstWon ? 1 : 0], { error: 'BUSY' })
  assert.deepEqual(results[firstWon ? 0 : 1], { exportStatus: 'saved' })
  assert.deepEqual(await stale(read), { error: 'INTERNAL' })
  assert.deepEqual(await handle(save), { error: 'BUSY' })
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), firstWon ? script : other)
  assert.deepEqual(await fs.readdir(dir), [path.basename(file)])
})
