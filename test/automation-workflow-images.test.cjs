// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const first = 'android:first'
const second = 'android:second'
const steps = [
  { action: 'assert_text', text: 'Ready' },
  { action: 'assert_not_text', text: 'Error' },
  { action: 'assert_app', name: 'org.example' },
  { action: 'assert_text', text: 'Next' },
]
const size = { width: 16, height: 24 }
const png = PNG.sync.write(new PNG({ ...size, fill: true }))

function setup(mode, started) {
  const reads = new Map()
  return fixture([first, second], async (op, key, params, c) => {
    if (op === 'layout.dump') {
      reads.set(key, (reads.get(key) ?? 0) + 1)
      const text = key === first ? 'Ready Next' : 'Ready private'
      return {
        artifact: { ...size, mimeType: 'application/xml' },
        bytes: Buffer.from(`<hierarchy><node text="${text}" bounds="[0,0][16,24]"/></hierarchy>`),
      }
    }
    if (op === 'apps.top') return { name: 'org.example' }
    if (mode === 'disconnect' && key === second && reads.get(key) === 3) {
      if (op === 'sessions.get') return { state: 'disconnected' }
      if (op === 'sessions.release') throw Error('Release not confirmed')
    }
    if (op !== 'screen.capture') return
    if (mode === 'error') throw Error('timeout')
    if (mode === 'cancel') {
      started.resolve()
      await new Promise((resolve) => c.signal.addEventListener('abort', resolve, { once: true }))
    }
    return {
      frame: { ...size, frameId: 'new', sessionId: mode === 'wrong' ? first : key, stale: false },
      bytes: mode === 'large' ? new Uint8Array(8 * 1024 * 1024 + 1) : png,
    }
  })
}

for (const mode of ['disabled', 'enabled', 'error', 'disconnect', 'wrong', 'large', 'cancel']) {
  test('desktop keeps device 2 step 4 failure and releases both leases with capture ' + mode, async () => {
    const started = Promise.withResolvers()
    const { run, calls, cancel, handle } = setup(mode, started)
    const pending = run(steps, mode === 'disabled' ? {} : { captureFailures: true })
    if (mode === 'cancel') {
      await started.promise
      await cancel()
    }
    const { report, failureImages, runInfo } = await pending
    const { issueText } = await handle({ command: 'preview-issue', runId: runInfo.id, row: 1, description: '' })
    assert.match(issueText, /ASSERTION_FAILED/)
    assert.doesNotMatch(issueText, /private|android:|Next/)
    if (mode === 'disconnect') assert.match(issueText, /original mirror session/)
    if (mode === 'large') assert.match(issueText, /image size limit/)
    if (mode === 'cancel') assert.match(issueText, /screenshot was cancelled/)
    if (mode === 'error') assert.match(issueText, /No screenshot available/)
    assert.ok(!Object.hasOwn(report, 'missingImages'))
    assert.equal(report.results[0].passed, true)
    const failed = report.results[1]
    assert.equal(failed.steps[3].index, 4)
    assert.equal(failed.steps[3].code, 'ASSERTION_FAILED')
    assert.equal(!!failed.cleanupFailed, mode === 'disconnect')
    assert.doesNotMatch(JSON.stringify(report), /bytes|private|elements|screen|png|variables/i)
    const targets = (op) => calls.filter(([name]) => name === op).map(([, key]) => key)
    assert.deepEqual(targets('sessions.release').sort(), [first, second])
    assert.equal(targets('layout.dump').length, 6)
    assert.deepEqual(targets('screen.capture'), ['disabled', 'disconnect'].includes(mode) ? [] : [second])
    if (mode === 'disabled') assert.equal(failureImages, undefined)
    else if (mode !== 'enabled') assert.deepEqual(failureImages, [])
    else {
      assert.deepEqual(failureImages, [{ device: second, index: 4, png: Uint8Array.from(png) }])
      assert.equal((await run(steps)).failureImages, undefined)
    }
  })
}

test('capture is opt-in with a boolean and cannot request final screens', async () => {
  const { run, calls } = setup()
  for (const options of [{ captureFailures: 1 }, { image: true }])
    assert.equal((await run(steps, options)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(calls, [])
})
