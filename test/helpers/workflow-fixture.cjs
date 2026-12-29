// SPDX-License-Identifier: MIT
const load = require('./load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { pageConnection } = load('src/common/automation/pageMap.ts')

// Keep the real desktop request parser, parallel runner, leases and actions.
// Only the boundary with the simulated device service is replaced.
module.exports = function fixture(keys, simulate, readCheckpoint, historyStore, baselineDirectory, logs, createSampler, pinRewind) {
  const calls = []
  const devices = keys.map((key) => ({
    key, connectionId: key.slice(key.indexOf(':') + 1), platform: key.split(':')[0], state: 'ready', transport: 'usb',
    ...(key.startsWith('android:') && { androidAttachment: 1 }),
  }))
  const deps = {
    createSampler,
    pinRewind,
    baselineDirectory,
    recorder: { refresh() {} },
    logs,
    historyStore,
    readCheckpoint,
    ready: async () => true,
    pageReader: (key, context) => {
      const connection = pageConnection(devices, key)
      return {
        connection, platform: devices.find(d => d.key === key)?.platform,
        current: () => connection === pageConnection(devices, key) && !context.signal.aborted,
        top: () => deps.call('apps.top', { device: key }, context),
        read: () => deps.call('layout.dump', { device: key, withDisplay: true }, context),
      }
    },
    call: async (op, params, context) => {
      const key = params.device ?? params.session ?? params.lease
      calls.push([op, key])
      const result = await simulate(op, key, params, context)
      if (result !== undefined) return result
      switch (op) {
        case 'devices.list': return { devices }
        case 'sessions.start': return { deviceKey: key, platform: key.split(':')[0], sessionId: key, leaseId: key }
        case 'sessions.get':
        case 'sessions.wait': return { state: 'running' }
        case 'sessions.release': return {}
        default: throw Error('Unexpected operation ' + op)
      }
    },
  }
  const desktop = new DesktopWorkflow(deps)
  return {
    calls, devices,
    handle: (request, save, files) => desktop.handle(request, save, files),
    run: (steps, options) => desktop.handle({
      command: 'run', devices: keys, script: { version: 1, steps }, parallelism: 2, ...options,
    }),
    cancel: () => desktop.handle({ command: 'cancel' }),
  }
}
