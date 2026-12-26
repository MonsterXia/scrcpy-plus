import { ipcMain, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { sendAll } from 'share/main/lib/window'
import type { AndroidProcessSample, AndroidProcessTarget } from 'common/androidPerformance'
import { nativeMirrors } from '../../window/nativeMirror'
import { readProcessSample } from './androidPerformance'
import type { IAppDeviceScope } from 'common/types'
import { acquireAndroidAdb, AndroidUserChanged, getAndroidInstallUser, installAndroidApk } from './android'
import {
  androidCleanBundleCache, androidCleanBundleData, androidGetBundleInfos, androidGetBundleCatalog,
  androidGetProcessCatalog, androidProcessGeneration, androidStartBundle, androidStopBundle, androidUninstallBundle,
} from './androidApps'
import { androidDumpLayout, androidScreencap, androidGetTopBundle } from './androidInspection'
import { androidGetWebviews, androidInspectWebview } from './androidWebviews'
import {
  androidCreateShell, androidWriteShell, androidResizeShell, androidKillShell, androidOpenHilog, androidCloseHilog,
  androidPauseHilog, androidResumeHilog, closeAndroidStreams,
} from './androidStreams'

let workspaceOpening: AbortController | undefined
let workspaceLease: ReturnType<typeof acquireAndroidAdb> | undefined

let workspaceKey: string | undefined
let disconnected = false
let pending: { request: string; controller: AbortController } | undefined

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
    const { adb } = await lease
    if (controller.signal.aborted || workspaceLease !== lease ||
        target.generation !== androidProcessGeneration(adb)) return { state: 'changed' }
    const [sample, draws] = await Promise.all([
      readProcessSample(adb, target, controller.signal),
      nativeMirrors.androidDraws(key, adb, controller.signal),
    ])
    if (controller.signal.aborted || workspaceLease !== lease) return { state: 'changed' }
    return sample.state === 'ok' ? { ...sample, draws } : sample
  } catch {
    return { state: disconnected || workspaceLease !== lease ? 'changed' : 'unavailable' }
  } finally {
    controller.abort()
    if (pending?.controller === controller) pending = undefined
  }
}

async function releaseWorkspace() {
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
  if (key === null) return released
  workspaceOpening = new AbortController()
  const opening = acquireAndroidAdb(key, workspaceOpening.signal)
  workspaceKey = key
  disconnected = false
  workspaceLease = opening
  const lost = () => {
    if (workspaceLease !== opening) return
    disconnected = true
    pending?.controller.abort()
  }
  void opening.then(({ adb }) => adb?.disconnected?.then(lost, lost), lost)
  await Promise.all([released, opening])
}

async function installBundle(key: string, filePath: string, scope?: IAppDeviceScope) {
  try {
    await installAndroidApk(key, filePath, undefined, undefined, requireAppUser(scope))
  } catch (error) {
    if (error instanceof AndroidUserChanged) return 'user-changed'
    throw error
  }
  sendAll('bundleInstalled', key)
}

function requireAppUser(scope?: IAppDeviceScope) {
  if (typeof scope?.androidUserId !== 'string' || !/^\d+$/.test(scope.androidUserId))
    throw new Error('Android app user scope is unavailable')
  return scope.androidUserId
}

export async function disposeAndroidTools() {
  await Promise.all([releaseWorkspace(), closeAndroidStreams()])
}

export function initAndroidTools(contents: WebContents) {
  const mainUrl = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  const handlers = {
    selectTools, sampleProcess, installBundle, getInstallUser: getAndroidInstallUser,
    getBundles: (key: string, system?: boolean, scope?: IAppDeviceScope) => androidGetBundleCatalog(key, system, scope?.androidUserId),
    getBundleInfos: (key: string, names: string[], scope?: IAppDeviceScope) => androidGetBundleInfos(key, names, undefined, requireAppUser(scope)),
    startBundle: (key: string, name: string, ability: string, scope?: IAppDeviceScope) => androidStartBundle(key, name, ability, undefined, requireAppUser(scope)),
    stopBundle: (key: string, name: string, scope?: IAppDeviceScope) => androidStopBundle(key, name, undefined, requireAppUser(scope)),
    cleanBundleCache: (key: string, name: string, scope?: IAppDeviceScope) => androidCleanBundleCache(key, name, undefined, requireAppUser(scope)),
    cleanBundleData: (key: string, name: string, scope?: IAppDeviceScope) => androidCleanBundleData(key, name, undefined, requireAppUser(scope)),
    uninstallBundle: (key: string, name: string, scope?: IAppDeviceScope) => androidUninstallBundle(key, name, undefined, requireAppUser(scope)),
    getProcesses: async (key: string, scope?: IAppDeviceScope) => {
      // A short reconnect can retain the same list key. Only the catalog may
      // reopen the workspace. A sampler can never follow it to a new transport.
      if (key === workspaceKey && disconnected) await selectTools(key)
      return androidGetProcessCatalog(key, scope?.androidUserId)
    },
    screencap: androidScreencap, dumpWindowHierarchy: (key: string) => androidDumpLayout(key), getTopBundle: androidGetTopBundle,
    getWebviews: androidGetWebviews, inspectWebview: androidInspectWebview,
    createShell: androidCreateShell, writeShell: androidWriteShell, resizeShell: androidResizeShell, killShell: androidKillShell,
    openHilog: androidOpenHilog, closeHilog: androidCloseHilog, pauseHilog: androidPauseHilog, resumeHilog: androidResumeHilog,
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
