import type { AndroidQuality, AndroidPreset } from './androidQuality'

interface DeviceProperties {
  key: string
  name: string
  model?: string
  brand?: string
  connectionId?: string
  connectionGeneration?: number
  ambiguousIdentity?: boolean
  transientIdentity?: boolean
  transport?: 'usb' | 'network' | 'emulator' | 'receiver'
  state?: 'ready' | 'unauthorized' | 'offline' | 'waiting' | 'unavailable'
}

// Raw HDC enumeration has a known source. The combined device list also tags each platform.
export interface HdcTarget extends DeviceProperties {
  ohosVersion: string
  sdkVersion: string
}

export type HarmonyTarget = HdcTarget & { platform: 'harmony'; androidAttachment?: never }
type NonHdcTarget = DeviceProperties & { ohosVersion?: never; sdkVersion?: never }
export type ITarget =
  | HarmonyTarget
  // Continuous Android discovery, independent of short-lived tool leases.
  | (NonHdcTarget & { platform: 'android'; workflowKey?: string; androidAttachment?: number; androidUsbSource?: 'adb' | 'direct' })
  | (NonHdcTarget & { platform: 'ios'; androidAttachment?: never })

export interface MirrorHeading { name: string; detail: string }
export type MirrorTarget<T extends ITarget = ITarget> = T & { mirrorTitle: string; mirrorHeading: MirrorHeading }
export type ScreencastTarget = MirrorTarget<HarmonyTarget> & { documentGeneration: number }
export type ScreencastState = 'starting' | 'running' | 'error'
export type MirrorPreferenceStatus = 'saved' | 'temporary' | 'failed'
export type IpcHarmonyQuality = (documentGeneration: number, scale?: 1 | 0.5 | null) =>
  Promise<{ scale: number; status: MirrorPreferenceStatus }>
export type IpcResetMirrorPreference = () => Promise<void>

export interface DeviceDiscovery {
  targets: ITarget[]
  /** Workspace-only mirror choices. Never selected by device tools. */
  temporaryAndroid?: ITarget[]
  workflowEmulators?: ITarget[]
  errors: string[]
}
export interface MirrorSession {
  id: string
  deviceKey: string
  /** Ephemeral GUI evidence, scoped to the current USB attachment. */
  firstMirror?: { phase: 'painted' | 'operated'; generation: number }
  temporaryAndroid?: { transport: 'network' | 'emulator'; endpoint: string; attachment: number }
  name: string
  brand?: string
  platform: MirrorPlatform
  state: 'starting' | 'authorizing' | 'waiting' | 'running' | 'disconnected' | 'error' | 'stopping'
  /** The window is reserved only to confirm a previous stop. */
  cleanupOnly?: true
  connectionIssue?: 'usb-access' | 'ios-wda' | 'ios-wda-update' | 'ios-wda-busy' | 'ios-wda-stalled' | 'ios-cleanup-unknown'
  quality?: AndroidQuality
  preferenceStatus?: MirrorPreferenceStatus
  videoMode?: 'screenshot' | 'video-starting' | 'video' | 'video-error'
}
export interface MirrorDisplay {
  width: number
  height: number
  rotation: number
  /** Native stream geometry of the pixels drawn on the canvas. */
  geometryEpoch?: number
}
export type NativeMirrorInput = (
  | { type: 'touch'; action: 'down' | 'move' | 'up' | 'cancel'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { type: 'key'; keyCode: number }
  | { type: 'text'; text: string; androidDirect?: boolean; paste?: true; composition?: true }
) & { display?: MirrorDisplay }
export interface NativeMirrorInfo {
  temporaryAndroid?: MirrorSession['temporaryAndroid']
  quality?: AndroidQuality
  preferenceStatus?: MirrorPreferenceStatus
  id: string
  target: MirrorTarget<Exclude<ITarget, HarmonyTarget>>
  state: MirrorSession['state']
  connectionIssue?: MirrorSession['connectionIssue']
  videoMode?: MirrorSession['videoMode']
}
export interface NativeMirrorFrame {
  format?: 'png'
  rotation?: number
  geometryEpoch?: number
  sessionId: string
  sequence: number
  data: Uint8Array
  timestamp: number
  config?: boolean
  keyFrame?: boolean
  configuration?: Uint8Array
  reset?: boolean
}
export type IpcNativeMirrorInfo = () => Promise<NativeMirrorInfo>
export type IpcAndroidQuality = (preset: AndroidPreset) => Promise<void>
export type IpcNativeMirrorOpen = (restart?: boolean) => Promise<void>
export type InstallResult = void | 'user-changed' | 'connection-changed'
// Only the main process knows the Android user and mirror that own a drop.
export type MirrorApkBatchId = string & { readonly mirrorApkBatch: unique symbol }
export type MirrorApkInstallResult = InstallResult | 'installed-before-disconnect' | 'unconfirmed-after-disconnect'
export type IpcBeginMirrorApkBatch = () => Promise<MirrorApkBatchId | 'connection-changed'>
export type IpcInstallMirrorApk = (batch: MirrorApkBatchId, filePath: string) => Promise<MirrorApkInstallResult>
export type IpcEndMirrorApkBatch = (batch: MirrorApkBatchId) => Promise<void>
export type IpcNativeMirrorVideo = (enabled: boolean, reason?: 'decode-error') => Promise<void>
export type IpcNativeMirrorInput = (input: NativeMirrorInput | { type: 'cancelPaste' }) => Promise<void>
export type MirrorSelectionStatus = 'copied' | 'cancelled' | 'empty' | 'unavailable' | 'unsupported' | 'write-failed' | 'timeout' | 'busy'
export type IpcNativeMirrorSelection = (action: 'copy' | 'cancel') => Promise<MirrorSelectionStatus>
/** Replies describe the server request, never the measured brightness of a phone. */
export type AndroidDisplayPowerState = 'off-accepted' | 'on-accepted' | 'unconfirmed' | 'unsupported'
export type IpcAndroidDisplayPower = (action: 'off' | 'on', epoch: number) => Promise<boolean>
// A normal acknowledgement releases the frame slot. True confirms decoded
// video, while 'png' confirms a successful canvas draw without starting video.
export type IpcNativeMirrorAck = (sequence: number, painted?: boolean | 'png') => Promise<void>
export type IpcNativeMirrorFit = (width: number, height: number, verticalInset: number, horizontalInset: number) => Promise<void>
export type IpcGetDevices = () => Promise<DeviceDiscovery>

// Persist the stable identity and package only. Each key press supplies its
// own discovery snapshot, never a saved transport generation or launch entry.
export interface WorkspaceShortcut {
  chord: string
  deviceId: string
  deviceLabel: string
  kind: 'mirror' | 'app'
  bundleId?: string
  appLabel?: string
  androidUserId?: string
}
export type IpcRunWorkspaceShortcut = (
  binding: WorkspaceShortcut, expected: ITarget
) => Promise<'started' | 'unavailable' | 'busy'>
export interface DiagnosticStep {
  key?: string
  stage: 'usb' | 'adb' | 'identity' | 'hdc' | 'debug' | 'control' | 'capture' | 'paint'
    | 'appleUsb' | 'trust' | 'metadata' | 'install' | 'launch' | 'developer' | 'wda' | 'replay'
  result: 'listed' | 'noServer' | 'busy' | 'denied' | 'timeout' | 'unknown' | 'enumerated' | 'authorized'
    | 'unauthorized' | 'offline' | 'ambiguous' | 'noPhone' | 'unchecked'
    | 'confirmed' | 'hdcFailed' | 'noHdcDevice' | 'debugFailed' | 'controlFailed' | 'captureFailed'
    | 'jpegFallback' | 'noPaint' | 'reconnecting' | 'awaitingPaint'
    | 'appleFailed' | 'noIos' | 'trustRequired' | 'infoFailed' | 'tooOld' | 'manual' | 'developerOff'
    | 'wdaMissing' | 'wdaInUse' | 'wdaOutdated' | 'screenshotFallback' | 'versionOk' | 'videoStarting'
  action?: 'prepare' | 'screenshots' | 'focus'
  generation?: number
  count?: number
}
export type IpcDiagnoseDevices = (platform: MirrorPlatform) => Promise<DiagnosticStep[]>
export type WirelessAndroidResult =
  | { status: 'connected'; key: string; attachment: number }
  | { status: 'invalid' | 'unpaired' | 'unavailable' | 'failed' | 'ambiguous' | 'pending' }
export type WirelessAndroidPairResult = { status: 'paired' | 'invalid' | 'failed' | 'unavailable' | 'cancelled' | 'busy' }
export type IpcPairWirelessAndroid = (address: string, port: string, code: string, requestId: string) => Promise<WirelessAndroidPairResult>
export type IpcCancelWirelessAndroidPair = (requestId: string) => Promise<void>
export type IpcConnectWirelessAndroid = (address: string, port: string) => Promise<WirelessAndroidResult>
export type IpcOpenTemporaryAndroidMirror = (key: string, attachment: number) => Promise<void>
export type IpcOpenIosMirror = (key: string, generation: number, mode: 'prepare' | 'screenshots') => Promise<void>
export type IpcGetMirrorSessions = () => Promise<MirrorSession[]>
export type IpcArrangeMirrors = () => Promise<void>
export type MirrorPlatform = ITarget['platform']
export type MirrorLayout = 'independent' | 'side-by-side' | 'merged'
export interface MirrorLayoutRequest { layout: MirrorLayout; deviceKeys?: string[] }
export type IpcGetMirrorLayout = () => Promise<MirrorLayout>
export type IpcFocusMirror = (deviceKey: string, temporaryAttachment?: number) => Promise<void>
export type IpcApplyMirrorLayout = (request: MirrorLayoutRequest) => Promise<void>
export type IpcShowMergedMirrors = () => Promise<void>
export type IpcStopMirrorSession = (id: string) => Promise<void>

export interface IBundleInfo {
  bundleName: string
  versionName: string
  icon: string
  label: string
  system: boolean
  apiTargetVersion: number
  vendor: string
  installTime: number
  releaseType: string
  supportsCleanCache?: boolean
  launchEntry?: string
}

export interface DeviceProcess {
  name: string
  uid?: string
  pid?: string
  user?: string
  res?: string
  '%cpu'?: string
  'time+'?: string
  args?: string
  bundleName?: string
}

export interface HarmonyOverview {
  name?: string
  brand?: string
  model?: string
  abi?: string
  serialNum: string
  kernelVersion: string
  processor: string
  physicalResolution: string
  memTotal: number
  memUsed: number
}

export interface ForegroundApplication {
  name: string
  pid: number
}

export interface DevicePortMapping {
  local: string
  remote: string
}

// Target-scoped requests share an initial device key. The remaining arguments
// and result reflect the registered handler, including async port mutations.
type DeviceRequest<Result, Args extends unknown[] = []> =
  (deviceKey: string, ...args: Args) => Promise<Result>

// Read failures reject. Only a successful empty enumeration yields [].
export type IpcGetHarmonyTargets = () => Promise<HdcTarget[]>
export type IpcGetDeviceOverview = DeviceRequest<Record<string, string | number>, [connectionGeneration?: number]>
export type IpcGetHarmonyOverview = DeviceRequest<HarmonyOverview>
export type IpcInputKey = DeviceRequest<void, [keyCode: number, connectionGeneration?: number]>
// A series pins Android discovery evidence or the HDC route across frames.
export type IpcScreencap = DeviceRequest<string, [connection?: number]>
// Reading a catalog can establish the current Android transport and user.
// Follow-up operations must use the scope returned with that catalog.
export interface AppCatalogQuery {
  connectionGeneration?: number
  androidUserId?: string
}
export type AndroidAppScope = { platform: 'android'; connectionGeneration: number; androidUserId: string }
export type HarmonyAppScope = { platform: 'harmony'; connectionGeneration: number; androidUserId?: never }
export type AppOperationScope = AndroidAppScope | HarmonyAppScope
export type AndroidInstallBatch = AndroidAppScope & { batch: number }
export type IpcGetBundles = DeviceRequest<{ names: string[]; scope: AppOperationScope }, [system?: boolean, query?: AppCatalogQuery]>
export type IpcInstallBundle = DeviceRequest<InstallResult, [filePath: string, scope: AppOperationScope]>
export type IpcGetBundleInfos = DeviceRequest<IBundleInfo[], [bundleNames: string[], scope: AppOperationScope]>
export type IpcStartBundle = DeviceRequest<void, [bundleName: string, launchEntry: string, scope: AppOperationScope]>
export type IpcStopBundle = DeviceRequest<void, [bundleName: string, scope: AppOperationScope]>
export type IpcCleanBundleData = IpcStopBundle
export type IpcCleanBundleCache = IpcStopBundle
export type IpcUninstallBundle = IpcStopBundle
export type IpcGetProcesses = DeviceRequest<{ rows: DeviceProcess[]; scope: AppOperationScope }, [query?: AppCatalogQuery]>

// IDs are opaque to the renderer. Only preload interprets the transport prefix.
export type ShellSessionId = string & { readonly stream: 'shell' }
export type DeviceLogStreamId = string & { readonly stream: 'deviceLogs' }
export type IpcCreateShell = DeviceRequest<ShellSessionId>
export type IpcActivateShell = (sessionId: ShellSessionId) => Promise<void>
export type IpcResizeAndroidShell = (sessionId: ShellSessionId, rows: number, cols: number) => Promise<void>
export type IpcWriteShell = (sessionId: ShellSessionId, data: string | Uint8Array) => Promise<void>
export type IpcKillShell = (sessionId: ShellSessionId) => void

export interface DeviceLogEntry {
  date: Date | string
  pid: number
  tid: number
  level: number
  type?: number
  domain?: string
  tag: string
  processName?: string
  message: string
}
export type IpcOpenDeviceLogs = DeviceRequest<DeviceLogStreamId>
export type IpcControlDeviceLogs = (streamId: DeviceLogStreamId) => Promise<void>

export type IpcDumpWindowHierarchy = DeviceRequest<string>
export type IpcListForwards = DeviceRequest<DevicePortMapping[], [connectionGeneration?: number]>
export type IpcListReverses = IpcListForwards
export type IpcForward = DeviceRequest<void, [local: string, remote: string, connectionGeneration?: number]>
export type IpcReverse = DeviceRequest<void, [remote: string, local: string, connectionGeneration?: number]>
export type IpcRemoveForward = IpcForward
export type IpcRemoveReverse = IpcReverse
export type IpcGetTopBundle = DeviceRequest<ForegroundApplication>
export type IpcGetWebviews = DeviceRequest<any[], [pid: number, generation?: number]>
export type IpcGetHarmonyWebviewBundle = DeviceRequest<ForegroundApplication & { generation: number }>
export type IpcInspectHarmonyWebview = DeviceRequest<void, [pid: number, id: string, generation: number]>
export interface MirrorPinState {
  windowId: number
  pinned: boolean
}
// Without a window ID the caller only requests a snapshot.
export type IpcMirrorPin = (expectedWindowId?: number) => void
export type IpcFitScreencast = (
  width: number,
  height: number,
  verticalInset: number,
) => Promise<void>
export type IpcGetDisplaySize = DeviceRequest<{ width: number; height: number }>
export type IpcCreateCaptureSession = DeviceRequest<string>
export interface CaptureFrameMetadata {
  codec: 'h264' | 'error'
  timestamp?: number
  config?: boolean
  keyFrame?: boolean
  promotion?: number
}
export type IpcRetryCaptureVideo = (sessionId: string, generation: number, promotion: number) => Promise<boolean>
export type IpcFinishCaptureVideo = (sessionId: string, generation: number, promotion: number, commit: boolean) => Promise<void>
export type IpcStartCaptureScreen = (
  sessionId: string,
  scale: number,
  generation: number,
  preferVideo?: boolean,
  videoFallback?: boolean,
) => Promise<void>
// stopped confirms this session's lease stop; released only frees an unused
// token; obsolete means it was already invalidated. Neither latter confirms
// device state, and a newer session may start after a confirmed stop.
export type IpcStopCaptureScreen = (
  sessionId: string,
) => Promise<'stopped' | 'released' | 'obsolete'>
type TouchDisplay = { width: number; height: number }
export type IpcTouchDown = (connectKey: string, x: number, y: number, display?: TouchDisplay) => void
export type IpcTouchMove = (connectKey: string, x: number, y: number) => void
export type IpcTouchUp = (connectKey: string, x: number, y: number, display?: TouchDisplay | 'cancel') => void
export type ScreencastInputAction =
  | { type: 'text'; text: string }
  | { type: 'keys'; keys: number[] }
export type IpcScreencastInput = (sessionId: string, action: ScreencastInputAction) => Promise<void>

export interface UpdateDownload {
  phase: 'downloading' | 'waiting' | 'retrying' | 'verifying'
  transferred: number
  total: number
  bytesPerSecond: number
}

export interface UpdateState {
  status: 'checking' | 'upToDate' | 'available' | 'unavailable' | 'error'
    | 'downloading' | 'downloadFailed' | 'ready' | 'installing' | 'installFailed'
  productName: string
  currentVersion: string
  latestVersion?: string
  canDownload?: boolean
  progress?: number
  download?: UpdateDownload
  releaseOpenFailed?: boolean
}
export type UpdateAction = 'cancel' | 'close' | 'openRelease' | 'download' | 'install'
export type IpcGetUpdateState = () => Promise<UpdateState>
export type IpcUpdateAction = (action: UpdateAction) => Promise<void>
