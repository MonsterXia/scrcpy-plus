// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const { transformSync } = require('esbuild')
const { test } = require('node:test')

function load(file, mocks) {
  const compiled = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module: compiled, exports: compiled.exports, require: id => mocks[id] ?? require(id),
    AbortController, AbortSignal, process,
  }, { filename: file })
  return compiled.exports
}

test('a native picker cannot move a transfer to a replacement connection with the same key', async () => {
  const root = resolve('workspace')
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url: pathToFileURL(resolve(root, 'renderer/index.html')).href },
  })
  const picker = Promise.withResolvers()
  const handlers = new Map()
  const commands = []
  let generation = new AbortController()
  const backend = { send: async () => { commands.push('upload') } }
  const main = load('src/main/lib/devices/deviceFiles.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => ({}) },
      dialog: { showOpenDialog: () => picker.promise },
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    },
    'common/deviceFiles': {},
    'share/common/util': { isDev: () => false },
    'share/main/lib/util': { resolve: file => resolve(root, file) },
    './androidShell': { waitForAndroidOperation: (_signal, operation) => operation() },
    './deviceFileOperations': {
      DeviceFileFailure: Error,
      validateDeviceFileRequest: request => request,
      uploadDeviceFile: transport => transport.send(),
    },
    './deviceFileTransport': {
      withDeviceFileConnection: (_target, _scope, work) => work({
        signal: generation.signal,
        backend: () => backend,
      }),
    },
  })
  const target = { key: 'same-key', platform: 'harmony', state: 'ready' }
  main.initDeviceFiles(contents, () => ({ ...target }))
  const request = handlers.get('runDeviceFiles')({ sender: contents, senderFrame: contents.mainFrame },
    target.key, { op: 'upload', path: '/' }, 'request')
  generation.abort()
  generation = new AbortController()
  picker.resolve({ canceled: false, filePaths: ['/test/source'] })
  const result = await request
  assert.equal(result.status, 'error')
  assert.equal(result.error, 'unavailable')
  assert.deepEqual(commands, [])
})

test('HDC transfers reject paths with ambiguous double quotes or control whitespace before command dispatch', async () => {
  const signals = new AbortController()
  const commands = []
  class DeviceFileFailure extends Error {
    constructor(code) { super(code); this.code = code }
  }
  const transport = load('src/main/lib/devices/deviceFileTransport.ts', {
    '@yume-chan/stream-extra': {},
    '../hdc/base': { bindHdcRoute: () => ({
      signal: signals.signal, assertCurrent() {},
    }) },
    '../hdc/finiteShell': {},
    '../hdc/hostCommand': { runHostCommand: async (_endpoint, _key, args) => {
      commands.push(args)
      return 'FileTransfer finish'
    } },
    './android': {},
    './androidShell': {},
    './androidDisconnect': {},
    './deviceFileOperations': { DeviceFileFailure, createDeviceFileBackend: backend => backend },
  })
  const target = { key: 'phone', platform: 'harmony' }
  const scope = { signal: signals.signal, deadline: Date.now() + 1000 }
  const work = async backend => {
    await assert.rejects(backend.receive('/device/report"draft"', '/host/safe'), { code: 'transferPath' })
    await assert.rejects(backend.send('/host/unsafe\tfile', '/device/safe'), { code: 'transferPath' })
    await backend.receive("/device/name with spaces and apostrophe's", '/host/safe')
  }
  await transport.withDeviceFileConnection(target, scope.signal, connection => work(connection.backend(scope)))
  assert.equal(commands.length, 1)
})
