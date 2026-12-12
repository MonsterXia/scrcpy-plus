// Read-only probes for the 40db0801 review and its fixes. Run from the repository root.
// All devices, account actions, windows and release requests are simulated.
// Pass an iOS helper directory to additionally check its real manifest.
const { EventEmitter } = require('node:events')
const fs = require('node:fs/promises')
const path = require('node:path')
const load = require('../../../test/helpers/load-automation.cjs')
const outcome = promise => promise.then(() => 'ok', error => error.code || error.message)

async function checkHelper(root) {
  const { IosHelper } = load('src/main/lib/ios-provisioning/helper.ts', { '../devices/ios-wda': {} })
  const { validateIosProvisioning } = await import('../../../script/ios-provisioning-resources.mjs')
  const checks = {}
  for (const flag of [false, true]) {
    const helper = new IosHelper(root, 'fixture', flag)
    checks[flag ? 'development' : 'packaged'] = await outcome(helper.deviceExecutable())
  }
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'))
  const count = type => manifest.files.filter(f => f.type === type).length
  return { total: manifest.files.length, links: count('symlink'), directories: count('directory'),
    buildValidator: await outcome(validateIosProvisioning(root)), ...checks }
}

async function checkLease(reacquire) {
  const { AutomationController } = load('src/main/automation/controller.ts')
  const target = { key: 'android:test', name: 'Test', platform: 'android', state: 'ready' }
  const requests = [], actions = [], handlers = new Map()
  const ctx = clientId => ({ clientId, signal: new AbortController().signal, deadline: Date.now() + 5000 })
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: {}, isDestroyed: () => false, send: (_, message) => requests.push(message),
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const metadata = { sequence: 1, width: 16, height: 32, generation: 1, rotation: 0, capturedAt: Date.now() }
  const controller = new AutomationController({
    instanceId: 'fixture', ipc: { handle: (name, fn) => handlers.set(name, fn) },
    discover: async () => ({ targets: [target], errors: [] }),
    open: async () => controller.attach({ target, gui: false, close: async () => {},
      window: { webContents: contents, isDestroyed: () => false } }),
    perform: async (_, action) => { actions.push(action.key) },
  })
  const a = await controller.start(target.key, ctx('a'))
  await controller.start(target.key, ctx('b'))
  handlers.get('automationFrameState')(event, { state: 'presented', metadata })
  const key = name => outcome(controller.input(a.sessionId, { type: 'key', key: name }, undefined, ctx('a')))
  const work = [key('home'), key('back')]
  await new Promise(setImmediate)
  if (requests.length !== 1 || actions.length) throw Error('Expected to be waiting for metadata')
  await controller.sessions.releaseLease(a.leaseId, ctx('a'))
  const released = controller.sessions.leases('a').length === 0
  const newLease = reacquire && (await controller.start(target.key, ctx('a'))).leaseId !== a.leaseId
  while (requests.length) {
    try { handlers.get('automationFrameResult')(event, requests.shift().requestId, { ok: true, metadata }) }
    catch (error) { if (error.code !== 'NOT_FOUND') throw error } // A revoked lease expires pending IPC.
    await new Promise(setImmediate)
  }
  return { released, newLease, results: await Promise.all(work), actions }
}

async function checkBinding() {
  const { IosProvisioning, runnerBundle } = load('src/main/lib/ios-provisioning/manager.ts')
  const udid = '01234567', old = 'TEAM000001', selected = 'TEAM000002'
  const data = { team: { teamId: old, bundleId: runnerBundle(old) }, devices: {} }
  const inspected = []
  const manager = new IosProvisioning({
    now: Date.now, isBusy: () => false, save: async () => { throw Error('write-failed') },
    run: async (_, request) => {
      if (request.op === 'account') return { authenticated: true, teams: [{ id: old }, { id: selected }] }
      if (request.op === 'inspect') {
        inspected.push(request.bundleId)
        return { installed: true, ready: true, expiresAt: Date.now() + 864000000 }
      }
      if (request.op === 'install') return {}
      throw Error('Unexpected operation')
    },
  }, data, () => {})
  await manager.restore()
  const selection = await outcome(manager.selectTeam(udid, selected))
  const preparation = await outcome(manager.prepare(udid))
  return { selection, preparation, managed: manager.managed(udid), inspected }
}

async function checkChannel() {
  const { AppUpdater } = require('electron-updater/out/AppUpdater')
  const { ReleaseProvider, beginReleaseCheck } = load('src/main/lib/ReleaseProvider.ts', {
    'electron-updater/out/providers/GitHubProvider': require('electron-updater/out/providers/GitHubProvider'),
    'electron-updater/out/providers/Provider': require('electron-updater/out/providers/Provider'),
  })
  const gate = Promise.withResolvers()
  const updater = new AppUpdater(undefined, {
    version: '1.0.0', isPackaged: true, whenReady: () => Promise.resolve(),
  })
  updater.logger = null
  updater.stagingUserIdPromise = { value: gate.promise }
  updater.autoDownload = false
  updater.allowPrerelease = false
  const releases = [{ tag_name: 'v1.0.1', prerelease: false, draft: false },
    { tag_name: 'v1.0.2-beta.1', prerelease: true, draft: false }]
  updater.clientPromise = Promise.resolve(new ReleaseProvider({}, updater, {
    platform: 'darwin', isUseMultipleRangeRequest: false,
    executor: { request: async ({ hostname, path }) => {
      if (hostname === 'api.github.com') return JSON.stringify(releases)
      const version = path.split('/download/v')[1].split('/')[0]
      return 'version: ' + version + '\nfiles:\n  - url: fixture.zip\n    sha512: fixture\n'
    } },
  }))
  const end = beginReleaseCheck(updater.allowPrerelease)
  try {
    const check = updater.checkForUpdates()
    await new Promise(setImmediate)
    updater.allowPrerelease = true
    gate.resolve('fixture')
    return { betaAtClick: false, betaAfterClick: true, firstCheck: (await check).updateInfo.version }
  } finally { end() }
}

async function main() {
  if (process.argv[2]) console.log('CORE-01', await checkHelper(path.resolve(process.argv[2])))
  console.log('CORE-02', await checkLease(false), await checkLease(true))
  console.log('CORE-03', await checkBinding())
  console.log('CORE-04', await checkChannel())
}
main().catch(error => { console.error(error); process.exitCode = 1 })
