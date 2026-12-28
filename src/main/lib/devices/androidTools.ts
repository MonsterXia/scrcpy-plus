import { ipcMain, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { sendAll } from 'share/main/lib/window'
import type { AndroidProcessSample, AndroidProcessTarget, LabRequest } from 'common/androidPerformance'
import { AndroidLab } from './androidLab'
import { nativeMirrors } from '../../window/nativeMirror'
import { readProcessSample } from './androidPerformance'
import type { AndroidAppScope, AppCatalogQuery, ITarget } from 'common/types'
import { withFrameStats } from './androidFrameProbe'
import type { MeasureAndroidLaunch } from 'common/androidLaunch'
import { measureLaunch } from './androidLaunch'
import { acquireAndroidAdb, AndroidConnectionChanged, AndroidUserChanged, installAndroidApk } from './android'
import {
  androidCleanBundleCache, androidCleanBundleData, androidGetBundleInfos, androidGetBundleCatalog,
  androidGetProcessCatalog, androidStartBundle, androidStopBundle, androidUninstallBundle,
} from './androidApps'
import { androidDumpLayout, androidScreencap, androidGetTopBundle } from './androidInspection'
import { androidGetWebviews, androidInspectWebview } from './androidWebviews'
import {
  androidCreateShell, androidActivateShell, androidWriteShell, androidResizeShell, androidKillShell,
  androidOpenLogcat, androidCloseLogcat, androidPauseLogcat, androidResumeLogcat, closeAndroidStreams,
} from './androidStreams'

let workspaceOpening: AbortController | undefined
let workspaceLease: ReturnType<typeof acquireAndroidAdb> | undefined

let workspaceKey: string | undefined
let disconnected = false
let pending: { request: string; controller: AbortController } | undefined
let launch: { id: string; controller: AbortController } | undefined

const measureApplication: MeasureAndroidLaunch = async (key, id, request) => {
  appTarget(key, request?.scope)
  if (typeof id !== 'string' || !id || id.length > 128 || key !== workspaceKey || disconnected || !workspaceLease)
    throw Error('Invalid Android launch request')
  launch?.controller.abort()
  const controller = new AbortController()
  launch = { id, controller }
  try {
    return await measureLaunch(key, request, controller.signal)
  } finally {
    if (launch?.controller === controller) launch = undefined
  }
}

async function sampleProcess(key: string, request: string, target?: AndroidProcessTarget): Promise<AndroidProcessSample> {
  if (typeof request !== 'string' || !request || request.length > 128) throw Error('Invalid sample request')
  if (!target) {
    if (pending?.request === request) pending.controller.abort()
    return { state: 'unavailable' }
  }
  const lease = workspaceLease
  if (!lease || disconnected || key !== workspaceKey) return { state: 'changed' }
  pending?.controller.abort()
  const controller = new AbortController()
  pending = { request, controller }
  try {
    const { adb, generation } = await lease
    if (controller.signal.aborted || workspaceLease !== lease ||
        target.generation !== generation) return { state: 'changed' }
    const [sample, draws] = await Promise.all([
      readProcessSample(adb, target, controller.signal, target.network === true),
      nativeMirrors.androidDraws(key, adb, controller.signal),
    ])
    if (controller.signal.aborted || workspaceLease !== lease) return { state: 'changed' }
    if (sample.state !== 'ok') return sample
    const result = target.bundle === undefined ? sample :
      await withFrameStats(adb, target, sample, controller.signal)
    if (controller.signal.aborted || workspaceLease !== lease) return { state: 'changed' }
    return result.state === 'ok' ? { ...result, draws } : result
  } catch {
    return { state: disconnected || workspaceLease !== lease ? 'changed' : 'unavailable' }
  } finally {
    controller.abort()
    if (pending?.controller === controller) pending = undefined
  }
}

async function releaseWorkspace() {
  launch?.controller.abort()
  pending?.controller.abort()
  workspaceKey = undefined
  workspaceOpening?.abort()
  workspaceOpening = undefined
  const lease = workspaceLease
  workspaceLease = undefined
  await (await lease?.catch(() => undefined))?.release()
}

async function selectTools(key: string | null) {
  const released = releaseWorkspace()
  if (key === null) { await released; return }
  workspaceOpening = new AbortController()
  const opening = acquireAndroidAdb(key, workspaceOpening.signal)
  workspaceKey = key
  disconnected = false
  workspaceLease = opening
  const lost = () => {
    if (workspaceLease !== opening) return
    disconnected = true
    launch?.controller.abort()
    pending?.controller.abort()
  }
  void opening.then(({ adb }) => adb?.disconnected?.then(lost, lost), lost)
  const [, lease] = await Promise.all([released, opening])
  if (workspaceLease === opening) return lease.generation
}

// A read can reopen a lost workspace. Old selections must never do so.
export async function refreshAndroidWorkspace(key: string) {
  if (key === workspaceKey && disconnected) await selectTools(key)
}

function appTarget(key: string, scope: AndroidAppScope) {
  const generation = scope?.connectionGeneration
  if (scope?.platform !== 'android' || typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1 ||
      typeof scope.androidUserId !== 'string' || !/^\d+$/.test(scope.androidUserId))
    throw new Error('Android app scope is unavailable')
  return { key, connectionGeneration: generation }
}

// Outside the application catalog no workspace lease is guaranteed. Hold
// the same transport through the picker and every APK in this batch.
const installs = new Map<number, ReturnType<typeof acquireAndroidAdb>>()
let nextBatch = 0

async function beginInstall(key: string) {
  if (installs.size >= 16) throw new Error('Too many Android installs')
  const batch = ++nextBatch
  const signal = AbortSignal.timeout(30000)
  const opening = acquireAndroidAdb(key, signal)
  installs.set(batch, opening)
  try {
    const lease = await opening
    const androidUserId = await lease.installUser(signal)
    lease.assertCurrent()
    return { platform: 'android' as const, batch, androidUserId, connectionGeneration: lease.generation }
  } catch (error) {
    await endInstall(batch)
    throw error
  }
}

async function endInstall(batch: number) {
  const opening = installs.get(batch)
  installs.delete(batch)
  await (await opening?.catch(() => undefined))?.release()
    .catch(error => console.warn('Android APK batch cleanup unconfirmed', error))
}

async function installBundle(key: string, filePath: string, scope: AndroidAppScope) {
  try {
    await installAndroidApk(appTarget(key, scope), filePath, undefined, undefined, scope.androidUserId)
  } catch (error) {
    if (error instanceof AndroidUserChanged) return 'user-changed'
    if (error instanceof AndroidConnectionChanged) return 'connection-changed'
    throw error
  }
  sendAll('applicationListChanged', key)
}

let monitor: AndroidLab | undefined

export async function disposeAndroidTools() {
  await Promise.all([monitor?.close(), releaseWorkspace(), closeAndroidStreams(), ...Array.from(installs.keys(), endInstall)])
}

export function createAndroidLab(current: (key: string) => ITarget | undefined) {
  return new AndroidLab(current, (key, adb, signal) => nativeMirrors.androidDraws(key, adb, signal))
}

export function initAndroidTools(contents: WebContents, current: (key: string) => ITarget | undefined) {
  const lab = createAndroidLab(current)
  monitor = lab
  const mainUrl = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  const handlers = {
    selectTools, sampleProcess, installBundle, beginInstall, endInstall,
    lab: (request: LabRequest) => lab.request(request),
    measureApplication,
    cancelLaunch: (id: string) => { if (launch?.id === id) launch?.controller.abort() },
    getBundles: async (key: string, system?: boolean, query?: AppCatalogQuery) => {
      await refreshAndroidWorkspace(key)
      return androidGetBundleCatalog(key, system, query?.androidUserId)
    },
    getBundleInfos: (key: string, names: string[], scope: AndroidAppScope) =>
      androidGetBundleInfos(appTarget(key, scope), names, undefined, scope.androidUserId),
    startBundle: (key: string, name: string, activity: string, scope: AndroidAppScope) =>
      androidStartBundle(appTarget(key, scope), name, activity, undefined, scope.androidUserId),
    stopBundle: (key: string, name: string, scope: AndroidAppScope) =>
      androidStopBundle(appTarget(key, scope), name, undefined, scope.androidUserId),
    cleanBundleCache: (key: string, name: string, scope: AndroidAppScope) =>
      androidCleanBundleCache(appTarget(key, scope), name, undefined, scope.androidUserId),
    cleanBundleData: (key: string, name: string, scope: AndroidAppScope) =>
      androidCleanBundleData(appTarget(key, scope), name, undefined, scope.androidUserId),
    uninstallBundle: (key: string, name: string, scope: AndroidAppScope) =>
      androidUninstallBundle(appTarget(key, scope), name, undefined, scope.androidUserId),
    getProcesses: async (key: string, query?: AppCatalogQuery) => {
      await refreshAndroidWorkspace(key)
      return androidGetProcessCatalog(key, query?.androidUserId)
    },
    screencap: androidScreencap, dumpWindowHierarchy: (key: string) => androidDumpLayout(key), getTopBundle: androidGetTopBundle,
    getWebviews: androidGetWebviews, inspectWebview: androidInspectWebview,
    createShell: androidCreateShell, activateShell: androidActivateShell,
    writeShell: androidWriteShell, resizeShell: androidResizeShell, killShell: androidKillShell,
    openDeviceLogs: androidOpenLogcat, closeDeviceLogs: androidCloseLogcat,
    pauseDeviceLogs: androidPauseLogcat, resumeDeviceLogs: androidResumeLogcat,
  }
  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle('android:' + name, (event, ...args) => {
      if (event.sender !== contents || event.senderFrame !== contents.mainFrame || event.senderFrame?.url !== mainUrl) {
        throw Error('Android tool window unavailable')
      }
      return Reflect.apply(handler, undefined, args)
    })
  }
  const cleanup = () => { void disposeAndroidTools().catch(error => console.warn('Android tool cleanup failed', error)) }
  contents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) cleanup() })
  contents.on('render-process-gone', cleanup)
  contents.once('destroyed', cleanup)
}
