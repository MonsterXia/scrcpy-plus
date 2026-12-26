// SPDX-License-Identifier: MIT
// Renderer arguments and the receiving main-process channel.
const key = 'fixture'
const session = 'fixture-session'
const args = {
  automationFrameState: [{ state: 'starting' }],
  automationFrameResult: ['request', { ok: false, code: 'UNAVAILABLE' }],
  iosSetup: [{ action: 'status' }], iosWdaSnapshot: ['ios:fixture', 'layout', 'request'],
  saveIosWdaScreenshot: ['iVBORw0KGgo=', 'request'],
  cancelIosWdaSnapshot: ['request'], runIosWorkspace: ['ios:fixture', { op: 'files', path: '/' }, 'request'],
  cancelIosWorkspace: ['request'], selectAndroidTools: [null],
  inspectAndroidWebview: ['android:fixture', 123, 'page'], resizeAndroidShell: ['android:session', 24, 80],
  activateHarmonyShell: [session],
  runDeviceFiles: ['android:fixture', { op: 'list', path: '/sdcard' }, 'request'],
  listDeviceFileRecoveries: [],
  dismissDeviceFileRecovery: ['request'],
  cancelDeviceFiles: ['request'],
  mcpSetup: [], testMcp: [], phoneWorkflow: [{ command: 'status' }],
  getDevices: [], getTargets: [], getOverview: [key], getDeviceOverview: [key],
  diagnoseDevices: ['android'], openIosMirror: ['ios:01234567', 9, 'screenshots'],
  getHarmonyWebviewBundle: [key], inspectHarmonyWebview: [key, 123, 'page', 1],
  getMirrorSessions: [], arrangeMirrors: [], getMirrorLayout: [], focusMirror: [key],
  compareMirror: [{ command: 'capture', requestId: 'test', mirrorId: 'mirror', deviceKey: key }],
  applyMirrorLayout: [{ layout: 'side-by-side', deviceKeys: [key] }], showMergedMirrors: [],
  reportDetails: [], saveProblemReport: [{ text: 'Sample report' }],
  stopMirrorSession: [session], nativeMirrorInfo: [], nativeMirrorOpen: [], androidQuality: ['smooth'], androidRecording: ['start'],
  nativeMirrorInstallUser: [], getAndroidInstallUser: ['android:fixture'],
  nativeMirrorInstallApk: ['/tmp/sample.apk', '12'], nativeMirrorVideo: [false, 'decode-error'],
  nativeMirrorInput: [{ type: 'touch', action: 'down', x: 4, y: 9 }], nativeMirrorAck: [3],
  nativeMirrorFit: [320, 640, 12, 8], showScreencast: [key], closeScreencast: [],
  fitScreencast: [500, 640, 32], setScreencastAlwaysOnTop: [true], getScreencastTarget: [], reportScreencastState: [1, 'starting'],
  createCaptureSession: [key], getDisplaySize: [key], startCaptureScreen: [session, 0.5, 7, false, true],
  retryCaptureVideo: [session, 7, 2], finishCaptureVideo: [session, 7, 2, true], stopCaptureScreen: [session],
  inputKey: [key, 3], touchDown: [key, 2, 6], touchMove: [key, 3, 7], touchUp: [key, 4, 8],
  screencastInput: [session, { type: 'text', text: '测🔎' }], openHdcCli: [],
  listForwards: [key], listReverses: [key], forward: [key, 'tcp:1000', 'tcp:2000'],
  reverse: [key, 'tcp:3000', 'tcp:4000'], removeForward: [key, 'tcp:1000', 'tcp:2000'],
  removeReverse: [key, 'tcp:3000', 'tcp:4000'], getUpdateState: [], updateAction: ['close'],
  getMainStore: ['setting'], setMainStore: ['setting', false], getSettingsStore: ['setting'],
  setSettingsStore: ['setting', 4], getScreencastStore: ['setting'], setScreencastStore: ['setting', null],
}
const aliases = {
  iosWdaSnapshot: 'ios:wdaSnapshot', cancelIosWdaSnapshot: 'ios:cancelWdaSnapshot',
  saveIosWdaScreenshot: 'ios:saveWdaScreenshot',
  runIosWorkspace: 'ios:workspace', cancelIosWorkspace: 'ios:cancelWorkspace',
  selectAndroidTools: 'android:selectTools', inspectAndroidWebview: 'android:inspectWebview',
  resizeAndroidShell: 'android:resizeShell', getAndroidInstallUser: 'android:getInstallUser',
}
module.exports = Object.entries(args).map(([name, args]) => ({ name, args, channel: aliases[name] ?? name }))
