const fs = require('node:fs')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')
const loadAutomation = require('./load-automation.cjs')
module.exports = function fixture(provisioning = {}, clock = Date, loadPage = contents => { contents.emit('did-navigate') }, android,
  media = loadAutomation('src/main/lib/devices/media.ts')) {
  const handlers = new Map(), windows = [], backends = [], notifications = []
  class AndroidUserChanged extends Error {}
  class Android {
    get usbSource() { return this.target.androidUsbSource }
    matchesUsbIdentity() { return true }
    constructor(target, preset) { this.preset = preset; this.target = target; this.closed = false; this.inputs = []; backends.push(this) }
    async start(frame, state) { this.frame = frame; this.state = state; state('connected') }
    get canInstallApks() { return !this.closed }
    hasPaintedDisplay(display) { return display?.geometryEpoch === 1 }
    restoreDisplayPower() {}
    closingSession() { return undefined }
    async close() { this.closed = true; this.finish?.() }
    async input(input, _display, _signal, onDispatch) { onDispatch?.(); this.inputs.push(input) }
    async setVideo(enabled) { this.videoEnabled = enabled; this.state(enabled ? 'video' : 'screenshot') }
  }
  class Ios extends Android { inputRevision = Symbol() }
  function load(file, mocks) {
    const module = { exports: {} }
    vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' }).code,
      { module, exports: module.exports, console, AbortController, AbortSignal, Date: clock, Buffer, setTimeout, clearTimeout, performance,
        require: id => Object.hasOwn(mocks, id) ? mocks[id] : require(id) })
    return module.exports
  }
  const mkv = loadAutomation('src/main/lib/devices/androidMatroska.ts')
  const video = load('src/main/lib/devices/androidRecording.ts', {
    './media': media, './androidMatroska': mkv,
    './recordingSound': load('src/main/lib/devices/recordingSound.ts', { './androidMatroska': mkv }),
  })
  const recording = loadAutomation('src/main/automation/mirrorRecording.ts')
  const { reportActions } = loadAutomation('src/main/automation/reportActions.ts')
  const screen = { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }) }
  const api = load('src/main/window/nativeMirror.ts', {
    './mappedKeys': loadAutomation('src/main/window/mappedKeys.ts', {
      'share/main/lib/window': { mirrorOwner: sender => windows.find(w => w.mirrorView.webContents === sender) },
      './mergedMirrors': { pinMergedTile: provisioning.pinMergedTile, mergedDeviceKey: provisioning.mergedDeviceKey },
    }),
    './nativeMappedKeys': loadAutomation('src/main/window/nativeMappedKeys.ts', {
      '../lib/devices/androidMappedKeys': { androidMappingApp: provisioning.androidMappingApp },
    }),
    '../../common/automation/workflowEmulator': loadAutomation('src/common/automation/workflowEmulator.ts'),
    './selectionCopy': load('src/main/window/selectionCopy.ts', {}),
    './mergedMirrors': { pinMergedTile: provisioning.pinMergedTile },
    '../lib/devices/androidTarget': loadAutomation('src/main/lib/devices/androidTarget.ts'),
    'common/deviceIdentity': loadAutomation('src/common/deviceIdentity.ts'),
    './screencastBounds': load('src/main/window/screencastBounds.ts', { electron: { screen } }),
    '../automation/reportActions': { reportActions },
    'common/androidQuality': load('src/common/androidQuality.ts', {}),
    '../automation/mirrorRecording': recording,
    '../lib/updateQuit': load('src/main/lib/updateQuit.ts', {}),
    './mirrorTitle': load('src/main/window/mirrorTitle.ts', {}),
    './mirrorPreferences': provisioning.preferences ?? {
      canRememberMirrorPreference: () => false,
      readMirrorPreference: () => undefined, writeMirrorPreference: () => 'temporary',
    },
    '../lib/ios-provisioning/manager': require('./load-ios.cjs')('src/main/lib/ios-provisioning/manager.ts'),
    '../lib/ios-provisioning': { setIosProvisioningBusy() {}, prepareManagedIos: async () => {}, cancelIosSetup() {}, iosSetup: async (_udid, action) => ({phase:'idle', action:action.action}), ...provisioning },
    electron: { clipboard: provisioning.clipboard, dialog: provisioning.dialog, ipcMain: { handle: (key, handler) => handlers.set(key, handler) }, screen },
    'share/main/lib/window': {
      sendTo(...args) { notifications.push(args) },
      create(options) {
        if (provisioning.createWindow) {
          const window = provisioning.createWindow(options)
          windows.push(window)
          return window
        }
        const window = new EventEmitter()
        window.options = options
        window.webContents = Object.assign(new EventEmitter(), { mainFrame: {} })
        const contents = Object.assign(new EventEmitter(), { mainFrame: {} })
        window.mirrorView = { webContents: contents }
        window.frames = []; contents.send = (...args) => window.frames.push(args)
        window.isDestroyed = () => window.destroyed === true
        contents.isDestroyed = window.isDestroyed
        window.destroy = () => { if (!window.destroyed) { window.destroyed = true; window.emit('closed') } }
        window.focus = () => { window.focused = true }; windows.push(window); return window
      },
      async loadPage(window) { return loadPage(window.mirrorView.webContents) }, getWin() {},
    },
    '../lib/devices/ios-ownership': load('src/main/lib/devices/ios-ownership.ts', {}),
    '../lib/devices/android': android ?? { AndroidMirror: Android, AndroidUserChanged },
    '../lib/devices/ios': { IosMirror: Ios },
    '../lib/devices/media': media,
    '../lib/devices/androidRecording': video,
    '../lib/devices/androidAudio': load('src/main/lib/devices/androidAudio.ts', {
      './androidPlayback': { readPlayback: provisioning.readPlayback },
    }),
  })
  const invoke = (name, window, ...args) => Promise.resolve().then(() => {
    const sender = window.mirrorView.webContents
    return handlers.get(name)({ sender, senderFrame: sender.mainFrame }, ...args)
  })
  return { ...api, handlers, windows, backends, invoke, Android, AndroidUserChanged, notifications, reportActions, recorder: recording.mirrorRecording }
}
