// SPDX-License-Identifier: MIT
// Real per-connection recording and replay. Only the draft delivery can reach
// the isolated desktop. Phone I/O is confined to this in-memory fixture.
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const load = require('../../helpers/load-automation.cjs')

module.exports = function recordedDraft(profile) {
  const { PhoneAutomation } = load('src/mcp/workflowTools.ts')
  const { phoneClient } = load('src/automation/phoneClient.ts')
  const desktop = phoneClient(profile)
  const size = { width: 240, height: 400 }
  const bytes = PNG.sync.write(new PNG(size))
  const layout = Buffer.from('<hierarchy><node class="android.widget.Button" text="Next" ' +
    'clickable="true" enabled="true" bounds="[20,20][200,100]"/></hierarchy>')
  function connect(key) {
    let frame = 0
    const inputs = []
    const signal = new AbortController().signal
    const phone = new PhoneAutomation(async (op, params, context) => {
      switch (op) {
        case 'workflow.draft':
          assert.equal(params.source, 'recording')
          return desktop(op, params, context)
        case 'devices.list':
          return { devices: [{ key, name: 'Demo', platform: 'android', transport: 'usb', state: 'ready' }], errors: [] }
        case 'sessions.start':
          assert.equal(params.device, key)
          return { sessionId: 'mock-session', leaseId: 'mock-lease', deviceKey: key, platform: 'android' }
        case 'sessions.wait':
        case 'sessions.get': return { state: 'running' }
        case 'sessions.release': return { state: 'stopped' }
        case 'apps.top': return { name: 'com.example.demo', pid: 42 }
        case 'screen.capture':
          return { frame: { ...size, frameId: 'frame' + ++frame, sessionId: params.session, stale: false }, bytes }
        case 'layout.dump':
          return { artifact: { ...size, mimeType: 'application/xml' }, bytes: layout }
        case 'input.tap':
        case 'input.text':
          inputs.push(params.text ?? [params.x, params.y])
          return { observationToken: 'input' + inputs.length }
        default: assert.fail('Unexpected simulated operation: ' + op)
      }
    }, { mode: 'automation', platforms: ['android'], allow: ['view', 'input'] }, assert.fail, async () => {})
    return { inputs, run: (name, params) => phone.run(name, params, 8000, signal), close: () => phone.close() }
  }
  return {
    async submit() {
      const device = 'android:source'
      const { run, inputs, close } = connect(device)
      const call = (name, params = {}) => run(name, { device, image: false, ...params })
      try {
        await run('phone_record', { command: 'start', device })
        const view = await call('phone_observe')
        await call('phone_tap', { id: view.elements[0].id })
        await call('phone_tap', { x: 40, y: 320 })
        await call('phone_type', { text: 'sample-original' })
        const { recordingId, recording } = await run('phone_record', { command: 'stop', preferLabels: true })
        assert.equal(recording.steps[0].label, 'Next')
        assert.equal(recording.steps[2].variable, 'input1')
        const result = await run('phone_record', { command: 'submit', recordingId })
        assert.equal(result.pending, true)
        assert.deepEqual(inputs, [[110, 60], [40, 320], 'sample-original'])
        return recording
      } finally {
        close()
      }
    },
    async replay(recording) {
      const { run, inputs, close } = connect('android:other')
      try {
        const result = await run('phone_replay', {
          devices: ['android:other'], variables: { input1: 'new-value' }, recording, image: false,
        })
        assert.ok(result.passed)
        assert.deepEqual(inputs, [[110, 60], [40, 320], 'new-value'])
      } finally {
        close()
      }
    },
  }
}
