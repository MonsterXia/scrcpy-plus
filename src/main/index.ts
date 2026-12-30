// SPDX-License-Identifier: MIT
import './automation/profile'
import 'share/main'
import { randomUUID } from 'node:crypto'
import { app, ipcMain } from 'electron'
import log from 'share/common/log'
import { getUserDataPath } from 'share/main/lib/util'
import { getWin, setDefaultOptions } from 'share/main/lib/window'
import { init as initTerminal } from 'share/main/window/terminal'
import { initMcpDesktop } from './automation/mcpDesktop'
import { attachAutomationLifecycle } from './automation/lifecycle'
import { createAutomationRuntime } from './automation/runtime'
import { startAutomationServer } from './automation/server'
import * as devices from './lib/devices'
import { getMainStore, getMirrorStartupStore } from './lib/store'
import type { StartupRequest } from 'common/mirrorStartup'
import { createAndroidLab, disposeAndroidTools, initAndroidTools, refreshAndroidWorkspace } from './lib/devices/androidTools'
import { initDeviceFiles } from './lib/devices/deviceFiles'
import { registerAndroidWireless } from './lib/devices/androidWireless'
import { initPhoneNotifications } from './lib/devices/phoneNotificationsIpc'
import { registerAppLinks } from './lib/devices/appLinks'
import { initIosWdaTools } from './lib/devices/ios-wda-tools-ipc'
import { initIosWorkspace } from './lib/devices/ios-workspace'
import { init as initHdc } from './lib/hdc'
import { initHarmonyToolDocument, registerHarmonyToolHandler } from './lib/hdc/toolDocument'
import { createHarmonyProcessSampler } from './lib/hdc/processSampler'
import { init as initMenu } from './lib/menu'
import { initScreenshotOcr } from './lib/screenshotOcr'
import { initPackageAnalysis } from './lib/packageAnalysis/ipc'
import { init as initScreencastPreparation } from './lib/screencastPreparation'
import { init as initUpdater } from './lib/updater'
import { registerProblemReports } from './window/problemReport'
import { getQualityExports } from './lib/qualityExports'
import { initMirrorPin } from './window/mirrorPin'
import { mirrorMediaSource } from './window/mirrorMedia'
import { registerWorkspaceShortcuts } from './window/workspaceShortcuts'
import { initMirrorOpacity } from './window/mirrorOpacity'
import { initMirrorFrame } from './window/mirrorFrame'
import { initMirrorDisplays } from './window/mirrorDisplays'
import { requestMergedPane } from './window/mergedMirrors'
import { initAndroidPlaybackPreferences } from './window/androidPlaybackPreferences'
import { initMirrorPreferences, readMirrorPreference } from './window/mirrorPreferences'
import { createMirrorStartup } from './window/mirrorStartup'
import { showWin, workspaceMirrors } from './window/main'

const logger = log('main')
logger.info('start')

app.on('ready', () => {
  logger.info('app ready')
  devices.initIdentityHistory(getMainStore())
  setDefaultOptions({ hasMirrorConflict: devices.hasIdentityConflict, watchMirrorDisplay: initMirrorDisplays() })
  initUpdater()
  initTerminal()
  void initHdc().catch(error => logger.error('Failed to initialize HDC', error))

  const instanceId = randomUUID()
  const runtime = createAutomationRuntime(instanceId, app.getVersion())
  attachAutomationLifecycle(app, () => startAutomationServer({
    profilePath: getUserDataPath(''),
    instanceId,
    recoverStaleLock: true,
    dispatch: runtime.dispatch,
  }), code => logger.error(code))

  initMirrorPreferences(devices.getMirrorPreferenceDevice)
  initScreencastPreparation(key => {
    const target = devices.getMirrorPreferenceDevice(key)
    if (target?.platform !== 'harmony') return
    const scale = readMirrorPreference(target)
    return typeof scale === 'number' ? scale : undefined
  })
  initMirrorPin()
  initMirrorOpacity()
  initMirrorFrame()
  ipcMain.handle('mergedPane', requestMergedPane)
  initAndroidPlaybackPreferences(devices.getCurrentDevice)
  showWin()
  const webContents = getWin('main')?.webContents
  if (!webContents) throw new Error('Main window unavailable after startup')
  const disposeVideo = initMcpDesktop(webContents, instanceId, runtime.activity, runtime.controller,
    runtime.recordingSource, runtime.taps, runtime.register, runtime.clearActivity,
    () => createAndroidLab(devices.getCurrentDevice), runtime.pageReader)
  initHarmonyToolDocument(webContents)
  registerAppLinks(devices.getCurrentDevice)
  registerAndroidWireless(devices.refreshTemporaryAndroid)
  registerHarmonyToolHandler('sampleHarmonyProcess', createHarmonyProcessSampler(devices.getCurrentDevice))
  registerHarmonyToolHandler('openTemporaryAndroidMirror', devices.openTemporaryAndroidMirror)
  const startup = createMirrorStartup({ ...workspaceMirrors, groups: getMainStore(), store: getMirrorStartupStore(),
    verifyIos: devices.verifyStartupIos })
  registerHarmonyToolHandler('mirrorStartup', (owner, request: StartupRequest) => startup.request(request, owner.signal))
  registerWorkspaceShortcuts()
  registerProblemReports()
  registerHarmonyToolHandler('getQualityExports', getQualityExports)
  const workspace = initIosWorkspace(webContents, devices.getCurrentDevice)
  const disposeDeviceFiles = initDeviceFiles(webContents, devices.getCurrentDevice, refreshAndroidWorkspace, mirrorMediaSource)
  const disposeNotifications = initPhoneNotifications(webContents, devices.getCurrentDevice)
  const reconcileWda = initIosWdaTools(devices.getCurrentDevice)
  const disposeOcr = initScreenshotOcr(webContents)
  const disposePackageAnalysis = initPackageAnalysis(webContents)

  devices.init(async () => {
    const cleanups = [
      disposeVideo,
      () => workspace.stopAll(),
      disposeAndroidTools,
      disposeDeviceFiles,
      disposeNotifications,
      () => runtime.usbPorts.dispose(),
      () => runtime.iosWorkspace.dispose(),
      disposeOcr,
      disposePackageAnalysis,
    ]
    const results = await Promise.allSettled(cleanups.map(async cleanup => cleanup()))
    const failure = results.find(result => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }, targets => {
    void workspace.reconcile(targets)
    runtime.iosWorkspace.reconcile(targets)
    reconcileWda(targets)
    runtime.usbPorts.reconcileIos(targets)
  }, startup)

  initAndroidTools(webContents, devices.getCurrentDevice)
  initMenu()
})
