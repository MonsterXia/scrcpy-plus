// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { DOMParser } = require('@xmldom/xmldom')
const load = require('./helpers/load-automation.cjs')

const pass = { index: 1, action: 'observe', ok: true, elapsedMs: 5 }
const failed = (code, action = 'tap') => ({
  index: 2, action, ok: false, elapsedMs: 10, code, outcome: 'not-started', message: 'private<&"value',
})
const report = (...devices) => ({
  passed: devices.every(d => d.passed),
  total: devices.length,
  succeeded: devices.filter(d => d.passed).length,
  elapsedMs: 1250,
  results: devices.map((device, i) => ({
    device: 'private-key-' + i, passed: false, elapsedMs: 101 + i, skipped: 0, steps: [pass],
    screen: { bytes: Buffer.from('private-image') }, ...device,
  })),
})

async function fixture(t, execute) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-xml-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'report.xml')
  const controller = new AbortController()
  const { runCli } = load('src/cli/index.ts', {
    '../automation/workflowRunner': { runWorkflow: run => execute(run, file, controller) },
  })
  const invoke = async (args, operation = 'run') => {
    let stdout = ''
    let stderr = ''
    const code = await runCli(['workflow', operation, '--json', '--file', '-', ...args], {
      stdin: [JSON.stringify({ version: 1, steps: [{ action: 'observe' }] })],
      stdout: s => { stdout += s },
      stderr: s => { stderr += s },
      signal: controller.signal,
    })
    return { code, stderr, body: JSON.parse(stdout) }
  }
  const run = (...devices) => invoke([...devices.flatMap(d => ['--device', d]), '--junit', file])
  const xml = async () => {
    const source = await fs.readFile(file, 'utf8')
    assert.doesNotMatch(source, /private|cHJpdmF0ZS1pbWFnZQ==|screen|bytes/)
    return new DOMParser({ onError: (_, msg) => assert.fail(msg) })
      .parseFromString(source, 'application/xml').documentElement
  }
  return { file, invoke, run, xml }
}

test('JUnit counts mixed device results once, escapes text and retains the first failure and cleanup', async t => {
  const mixed = report(
    { passed: true },
    { steps: [pass, failed('ASSERTION_FAILED', 'assert_text')], cleanupFailed: true },
    { steps: [pass, failed('TIMEOUT')] },
    { steps: [pass, failed('CANCELLED')] },
    { cleanupFailed: true },
  )
  const f = await fixture(t, () => mixed)
  const { code, stderr, body } = await f.run(...mixed.results.map(r => r.device))
  assert.equal(code, 1)
  assert.equal(stderr, '')
  assert.equal(body.ok, true)
  assert.equal(body.data.succeeded, 1)
  const suite = await f.xml()
  assert.equal(suite.tagName, 'testsuite')
  assert.equal(suite.getAttribute('time'), '1.250')
  assert.equal(suite.getAttribute('tests'), '5')
  assert.equal(suite.getAttribute('failures'), '1')
  assert.equal(suite.getAttribute('errors'), '3')
  assert.equal(suite.getAttribute('skipped'), '0')
  const cases = Array.from(suite.getElementsByTagName('testcase'))
  assert.deepEqual(cases.map(c => c.getAttribute('name')), [1, 2, 3, 4, 5].map(i => 'Device ' + i))
  assert.equal(cases[0].getAttribute('time'), '0.101')
  assert.equal(cases[0].childNodes.length, 0)
  const failure = cases[1].getElementsByTagName('failure')[0]
  assert.equal(failure.getAttribute('type'), 'ASSERTION_FAILED')
  assert.match(failure.textContent, /Step 2 \(assert_text\) ASSERTION_FAILED .* & CLEANUP_FAILED/)
  assert.equal(failure.getAttribute('message'), failure.textContent)
  assert.deepEqual(cases.slice(2).map(c => c.firstChild.getAttribute('type')),
    ['TIMEOUT', 'CANCELLED', 'CLEANUP_FAILED'])
})

test('JUnit preserves the successful and interrupted CLI exit codes', async t => {
  const success = await fixture(t, () => report({ passed: true }))
  assert.equal((await success.run('a')).code, 0)
  assert.equal((await success.xml()).getAttribute('errors'), '0')
  const aborted = await fixture(t, (_, __, controller) => {
    controller.abort()
    return report({ steps: [failed('CANCELLED')] })
  })
  assert.equal((await aborted.run('b')).code, 130)
  assert.equal((await aborted.xml()).getElementsByTagName('error')[0].getAttribute('type'), 'CANCELLED')
})

test('invalid JUnit destinations and flags fail before the workflow can issue device actions', async t => {
  let calls = 0
  const f = await fixture(t, () => { calls++ })
  await fs.writeFile(f.file, 'original')
  for (const dest of ['', '-', f.file, path.join(path.dirname(f.file), 'missing', 'out.xml')]) {
    const invalid = await f.invoke(['--device', 'a', '--junit', dest])
    assert.equal(invalid.code, 2)
    assert.equal(invalid.body.error.code, 'INVALID_ARGUMENT')
  }
  assert.equal((await f.invoke(['--junit', f.file], 'validate')).code, 2)
  assert.equal((await f.invoke(['--device', 'a', '--junit'])).code, 2)
  assert.equal(calls, 0)
  assert.equal(await fs.readFile(f.file, 'utf8'), 'original')
})

test('a racing writer cannot be overwritten and publication failure keeps stdout JSON usable', async t => {
  const f = await fixture(t, async (_, file) => {
    await fs.writeFile(file, 'another job')
    return report({ passed: true })
  })
  const { code, body, stderr } = await f.run('a')
  assert.equal(code, 1)
  assert.equal(body.data.passed, true)
  assert.match(stderr, /Could not save JUnit XML/)
  assert.equal(await fs.readFile(f.file, 'utf8'), 'another job')
  assert.deepEqual(await fs.readdir(path.dirname(f.file)), ['report.xml'])
})
