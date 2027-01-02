// SPDX-License-Identifier: MIT
import { webUtils } from 'electron'
import type {
  IpcGetQualityExports, IpcSetReportRecording, IpcSetReportRewind, IpcReplyReportLogs,
  IpcReportLogs, IpcReportDetails, IpcSaveProblemReport,
} from 'common/problemReport'
import type { IpcReplyRunRewind } from 'common/runRewind'
import type { DeviceFileRecovery, DeviceFileResult, RunDeviceFiles } from 'common/deviceFiles'
import { isMirrorMedia } from '../common/mirrorMedia'
import type { IpcAndroidDraws, IpcAndroidLab, IpcProcessSample } from 'common/androidPerformance'
import type { IpcHarmonyProcessSample } from 'common/harmonyPerformance'
import type { MeasureAndroidLaunch } from 'common/androidLaunch'
import type { CheckAppLink, OpenAppLink } from 'common/appLinks'
import type { IpcAndroidAudio, IpcAndroidAudioAck, IpcAndroidPlaybackPreferences } from 'common/androidAudio'
import type { IpcAndroidRecording } from 'common/androidRecording'
import type { IpcSyncTap } from 'common/automation/tapGroup'
import type { IpcMergedVideo } from 'common/mergedVideo'
import type { IpcVirtualCamera } from 'common/virtualCamera'
import type { IpcPhoneWorkflow } from 'common/automation/desktopWorkflow'
import type { IpcProjectDeployment } from 'common/automation/deployment'
import type { AnalyzePackage } from 'common/packageAnalysis'
import type { IpcMcpSetup, IpcMcpTest } from 'common/automation/mcp'
import type { IpcExplore } from 'common/automation/exploration'
import type { IpcPhoneNotifications } from 'common/phoneNotifications'
import type { CompareMirror, FrameResponse, FrameState } from 'common/automation/frames'
import type { IpcIosSetup } from 'common/iosProvisioning'
import type { IpcCancelIosWdaSnapshot, IpcIosWdaSnapshot, IpcSaveIosWdaScreenshot } from 'common/iosWdaTools'
import type { RunIosWorkspace } from 'common/iosWorkspace'
import type * as Desktop from 'common/types'
import type { HomeFavorite } from 'common/deviceIdentity'
import type { IpcMirrorOpacity } from 'common/mirrorOpacity'
import type { IpcMirrorFrame } from 'common/mirrorFrame'
import type { IpcMappedKeys } from 'common/mappedKeys'
import type { IpcGetMergedArrangement, IpcMergedPane } from 'common/mergedPane'
import type { CancelScreenshotRecognition, RecognizeScreenshot } from 'common/screenshotOcr'
import type { IpcRestoreGroup } from 'common/mirrorGroup'
import type { IpcMirrorStartup } from 'common/mirrorStartup'
import type { IpcMirrorDisplays } from 'common/mirrorDisplays'
import type { IpcGetStore, IpcSetStore } from 'share/common/types'
import shared from 'share/preload/main'
import { invoke } from 'share/preload/util'
import { deviceTools } from './deviceTools'

type Command = (...args: any[]) => void

// Bind same-name IPC once during preload initialization. Each factory retains
// the handler's public signature, including the conversion of void to Promise<void>.
function bindNamed<Factories extends Record<string, (name: string) => unknown>>(factories: Factories) {
  const methods = Object.entries(factories).map(([name, bind]) => [name, bind(name)])
  return Object.fromEntries(methods) as { [Name in keyof Factories]: ReturnType<Factories[Name]> }
}

const named = bindNamed({
  getMainStore: invoke<IpcGetStore>,
  getHomeFavorites: invoke<() => HomeFavorite[]>,
  setMainStore: invoke<IpcSetStore>,
  getSettingsStore: invoke<IpcGetStore>,
  mcpSetup: invoke<IpcMcpSetup>,
  exploreShop: invoke<IpcExplore>,
  phoneNotifications: invoke<IpcPhoneNotifications>,
  testMcp: invoke<IpcMcpTest>,
  phoneWorkflow: invoke<IpcPhoneWorkflow>,
  projectDeployment: invoke<IpcProjectDeployment>,
  analyzePackage: (channel: string): AnalyzePackage => {
    const send = invoke<AnalyzePackage<string>>(channel)
    return async (id, file) => {
      let path: string
      try { path = webUtils.getPathForFile(file) } catch { return { error: 'invalid' } }
      return path ? send(id, path) : { error: 'invalid' }
    }
  },
  cancelPackageAnalysis: invoke<(id: string) => Promise<void>>,
  setSettingsStore: invoke<IpcSetStore>,
  getScreencastStore: invoke<IpcGetStore>,
  harmonyQuality: invoke<Desktop.IpcHarmonyQuality>,
  setScreencastStore: invoke<IpcSetStore>,
  getUpdateState: invoke<Desktop.IpcGetUpdateState>,
  updateAction: invoke<Desktop.IpcUpdateAction>,

  getDevices: invoke<Desktop.IpcGetDevices>,
  openAppLink: invoke<OpenAppLink>,
  checkAppLink: invoke<CheckAppLink>,
  cancelAppLink: invoke<(id: string) => void>,
  runWorkspaceShortcut: invoke<Desktop.IpcRunWorkspaceShortcut>,
  diagnoseDevices: invoke<Desktop.IpcDiagnoseDevices>,
  pairWirelessAndroid: invoke<Desktop.IpcPairWirelessAndroid>,
  cancelWirelessAndroidPair: invoke<Desktop.IpcCancelWirelessAndroidPair>,
  connectWirelessAndroid: invoke<Desktop.IpcConnectWirelessAndroid>,
  openTemporaryAndroidMirror: invoke<Desktop.IpcOpenTemporaryAndroidMirror>,
  openIosMirror: invoke<Desktop.IpcOpenIosMirror>,
  runDeviceFiles: (channel: string): RunDeviceFiles => {
    const send = invoke<RunDeviceFiles<string>>(channel)
    return (...args) => {
      const [key, request, id, generation, files] = args
      if (args.length === 3) return send(key, request, id)
      if (!files) return send(key, request, id, generation)
      // Never accept local source paths from page JavaScript. Only Electron
      // can resolve the actual files provided by the desktop drop.
      return send(key, request, id, generation, Array.from(files, file => {
        try { return webUtils.getPathForFile(file) } catch { return '' }
      }))
    }
  },
  confirmDeviceFileBatch: invoke<(id: string) => Promise<void>>,
  cancelMirrorMedia: invoke<(id: string) => Promise<void>>,
  listDeviceFileRecoveries: invoke<() => Promise<DeviceFileRecovery[]>>,
  dismissDeviceFileRecovery: invoke<(id: string) => Promise<void>>,
  cancelDeviceFiles: invoke<(id: string) => Promise<void>>,
  getHarmonyTargets: invoke<Desktop.IpcGetHarmonyTargets>,
  getDeviceOverview: invoke<Desktop.IpcGetDeviceOverview>,
  getHarmonyOverview: invoke<Desktop.IpcGetHarmonyOverview>,
  iosSetup: invoke<IpcIosSetup>,
  openHdcCli: invoke<Command>,
  getHarmonyWebviewBundle: invoke<Desktop.IpcGetHarmonyWebviewBundle>,
  inspectHarmonyWebview: invoke<Desktop.IpcInspectHarmonyWebview>,
  inputKey: invoke<Desktop.IpcInputKey>,
  listForwards: invoke<Desktop.IpcListForwards>,
  listReverses: invoke<Desktop.IpcListReverses>,
  forward: invoke<Desktop.IpcForward>,
  reverse: invoke<Desktop.IpcReverse>,
  removeForward: invoke<Desktop.IpcRemoveForward>,
  removeReverse: invoke<Desktop.IpcRemoveReverse>,

  getMirrorSessions: invoke<Desktop.IpcGetMirrorSessions>,
  chooseTapPrimary: invoke<() => void>,
  syncTap: invoke<IpcSyncTap>,
  mergedVideo: invoke<IpcMergedVideo>,
  virtualCamera: invoke<IpcVirtualCamera>,
  stopVirtualCamera: invoke<() => void>,
  stopMergedVideo: invoke<() => void>,
  restoreMirrorGroup: invoke<IpcRestoreGroup>,
  mirrorStartup: invoke<IpcMirrorStartup>,
  mirrorDisplays: invoke<IpcMirrorDisplays>,
  compareMirror: invoke<CompareMirror>,
  getMirrorLayout: invoke<Desktop.IpcGetMirrorLayout>,
  getMergedArrangement: invoke<IpcGetMergedArrangement>,
  focusMirror: invoke<Desktop.IpcFocusMirror>,
  arrangeMirrors: invoke<Desktop.IpcArrangeMirrors>,
  applyMirrorLayout: invoke<Desktop.IpcApplyMirrorLayout>,
  showMergedMirrors: invoke<Desktop.IpcShowMergedMirrors>,
  stopMirrorSession: invoke<Desktop.IpcStopMirrorSession>,
  setReportRecording: invoke<IpcSetReportRecording>,
  setReportRewind: invoke<IpcSetReportRewind>,
  replyRunRewind: invoke<IpcReplyRunRewind>,
  reportLogs: invoke<IpcReportLogs>,
  replyReportLogs: invoke<IpcReplyReportLogs>,
  reportDetails: invoke<IpcReportDetails>,
  saveProblemReport: invoke<IpcSaveProblemReport>,
  getQualityExports: invoke<IpcGetQualityExports>,
  nativeMirrorInfo: invoke<Desktop.IpcNativeMirrorInfo>,
  androidDraws: invoke<IpcAndroidDraws>,
  androidAudio: invoke<IpcAndroidAudio>,
  androidAudioAck: invoke<IpcAndroidAudioAck>,
  androidPlaybackPreferences: invoke<IpcAndroidPlaybackPreferences>,
  androidRecording: invoke<IpcAndroidRecording>,
  androidQuality: invoke<Desktop.IpcAndroidQuality>,
  resetMirrorPreference: invoke<Desktop.IpcResetMirrorPreference>,
  nativeMirrorOpen: invoke<Desktop.IpcNativeMirrorOpen>,
  nativeMirrorVideo: invoke<Desktop.IpcNativeMirrorVideo>,
  nativeMirrorInput: invoke<Desktop.IpcNativeMirrorInput>,
  nativeMirrorMappedKeys: invoke<IpcMappedKeys>,
  nativeMirrorAck: invoke<Desktop.IpcNativeMirrorAck>,
  nativeMirrorFit: invoke<Desktop.IpcNativeMirrorFit>,
  beginMirrorApkBatch: invoke<Desktop.IpcBeginMirrorApkBatch>,
  installMirrorApk: invoke<Desktop.IpcInstallMirrorApk>,
  endMirrorApkBatch: invoke<Desktop.IpcEndMirrorApkBatch>,

  showScreencast: invoke<Command>,
  closeScreencast: invoke<Command>,
  fitScreencast: invoke<Desktop.IpcFitScreencast>,
  getScreencastTarget: invoke<() => Promise<Desktop.ScreencastTarget>>,
  reportScreencastState: invoke<(documentGeneration: number, state: Desktop.ScreencastState) => void>,
  mirrorPin: invoke<Desktop.IpcMirrorPin>,
  mirrorOpacity: invoke<IpcMirrorOpacity>,
  mirrorFrame: invoke<IpcMirrorFrame>,
  mergedPane: invoke<IpcMergedPane>,
  createCaptureSession: invoke<Desktop.IpcCreateCaptureSession>,
  getDisplaySize: invoke<Desktop.IpcGetDisplaySize>,
  startCaptureScreen: invoke<Desktop.IpcStartCaptureScreen>,
  retryCaptureVideo: invoke<Desktop.IpcRetryCaptureVideo>,
  finishCaptureVideo: invoke<Desktop.IpcFinishCaptureVideo>,
  stopCaptureScreen: invoke<Desktop.IpcStopCaptureScreen>,
  screencastKey: invoke<(code: number) => Promise<void>>,
  screencastInput: invoke<Desktop.IpcScreencastInput>,
  screencastMappedKeys: invoke<IpcMappedKeys>,
  touchDown: invoke<Desktop.IpcTouchDown>,
  touchMove: invoke<Desktop.IpcTouchMove>,
  touchUp: invoke<Desktop.IpcTouchUp>,
  automationFrameState: invoke<(state: FrameState) => Promise<void>>,
  automationFrameResult: invoke<(requestId: string, result: FrameResponse) => Promise<void>>,
})

// The page can claim the current desktop drop once. Never accept a File,
// string path or alternate destination from the page for a mirror transfer.
let mediaDrop: DragEvent | undefined
let mediaClick: MouseEvent | undefined
window.addEventListener('drop', event => { mediaDrop = event.isTrusted ? event : undefined }, true)
window.addEventListener('drop', () => { mediaDrop = undefined })
window.addEventListener('click', event => {
  mediaClick = event.isTrusted && event.target instanceof window.HTMLButtonElement &&
    event.target.matches('button[data-media-upload="confirm"]:enabled') ? event : undefined
}, true)
window.addEventListener('click', () => { mediaClick = undefined })
const sendMedia = invoke<(id: string, paths: string[]) => Promise<DeviceFileResult>>('runMirrorMedia')
const startMedia = invoke<(id: string) => Promise<void>>('confirmMirrorMedia')
async function runMirrorMedia(id: string): Promise<DeviceFileResult> {
  const drop = mediaDrop
  mediaDrop = undefined
  if (!drop?.eventPhase || !drop.dataTransfer) return { status: 'error', error: 'invalid' }
  const files = Array.from(drop.dataTransfer.files).filter(file => isMirrorMedia(file.name))
  let paths: string[]
  try { paths = files.map(file => webUtils.getPathForFile(file)) }
  catch { return { status: 'error', error: 'invalid' } }
  if (!paths.length || paths.some(path => !path)) return { status: 'error', error: 'invalid' }
  return sendMedia(id, paths)
}
async function confirmMirrorMedia(id: string) {
  if (!mediaClick?.eventPhase) return
  mediaClick = undefined
  return startMedia(id)
}

// Bind one direction to one trusted click. A page cannot turn a Restore
// gesture into an off request or retain it for a replacement attachment.
let displayClick: { event: MouseEvent; action: string | undefined } | undefined
window.addEventListener('click', event => {
  displayClick = event.isTrusted && event.target instanceof window.HTMLButtonElement &&
    event.target.matches('button[data-display-power]:enabled:not([aria-disabled="true"])')
    ? { event, action: event.target.dataset.displayPower } : undefined
}, true)
window.addEventListener('click', () => { displayClick = undefined })
const changeDisplay = invoke<Desktop.IpcAndroidDisplayPower>('androidDisplayPower')
const androidDisplayPower: Desktop.IpcAndroidDisplayPower = async (action, epoch) => {
  const click = displayClick
  displayClick = undefined
  if (!click?.event.eventPhase || click.action !== action || (action !== 'off' && action !== 'on')) return false
  return changeDisplay(action, epoch)
}

// Only the trusted click currently being dispatched can start one read.
// Never leave transient user activation available for a later page callback.
let selectionClick: MouseEvent | undefined
window.addEventListener('click', event => {
  selectionClick = event.isTrusted && event.target instanceof window.HTMLButtonElement &&
    event.target.matches('button[data-copy-selection="copy"]:enabled') ? event : undefined
}, true)
window.addEventListener('click', () => { selectionClick = undefined })
const requestSelection = invoke<Desktop.IpcNativeMirrorSelection>('nativeMirrorSelection')
const nativeMirrorSelection: Desktop.IpcNativeMirrorSelection = async action => {
  if (action === 'cancel') return requestSelection(action)
  if (action !== 'copy' || !selectionClick?.eventPhase) return 'unavailable'
  selectionClick = undefined
  return requestSelection(action)
}

export default {
  ...shared,
  ...deviceTools,
  ...named,
  runMirrorMedia,
  confirmMirrorMedia,
  androidDisplayPower,
  nativeMirrorSelection,
  // Earlier desktop probes called these HDC-only methods by their unqualified names.
  /** @deprecated Use getHarmonyTargets for HDC or getDevices for the combined list. */
  getTargets: named.getHarmonyTargets,
  /** @deprecated Use getHarmonyOverview for HDC or getDeviceOverview for a discovered device. */
  getOverview: named.getHarmonyOverview,
  runIosWorkspace: invoke<RunIosWorkspace>('ios:workspace'),
  cancelIosWorkspace: invoke<(id: string) => Promise<void>>('ios:cancelWorkspace'),
  iosWdaSnapshot: invoke<IpcIosWdaSnapshot>('ios:wdaSnapshot'),
  recognizeScreenshot: invoke<RecognizeScreenshot>('screenshot:recognize'),
  cancelScreenshotRecognition: invoke<CancelScreenshotRecognition>('screenshot:cancelRecognition'),
  saveIosWdaScreenshot: invoke<IpcSaveIosWdaScreenshot>('ios:saveWdaScreenshot'),
  cancelIosWdaSnapshot: invoke<IpcCancelIosWdaSnapshot>('ios:cancelWdaSnapshot'),
  sampleAndroidProcess: invoke<IpcProcessSample>('android:sampleProcess'),
  sampleHarmonyProcess: invoke<IpcHarmonyProcessSample>('sampleHarmonyProcess'),
  androidLab: invoke<IpcAndroidLab>('android:lab'),
  measureAndroidLaunch: invoke<MeasureAndroidLaunch>('android:measureApplication'),
  cancelAndroidLaunch: invoke<(id: string) => Promise<void>>('android:cancelLaunch'),
  selectAndroidTools: invoke<(key: string | null) => Promise<number | undefined>>('android:selectTools'),
  beginAndroidInstall: invoke<(key: string) => Promise<Desktop.AndroidInstallBatch>>('android:beginInstall'),
  endAndroidInstall: invoke<(batch: number) => Promise<void>>('android:endInstall'),
  resizeAndroidShell: invoke<Desktop.IpcResizeAndroidShell>('android:resizeShell'),
  inspectAndroidWebview: invoke<(key: string, pid: number, pageId: string) => Promise<void>>('android:inspectWebview'),
}
