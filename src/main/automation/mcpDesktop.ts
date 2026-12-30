// SPDX-License-Identifier: MIT
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { getUserDataPath, resolve } from 'share/main/lib/util'
import { callAutomation } from '../../automation/client'
import { defaultMcpPreferences, policyFor, validPreferences } from '../../common/automation/mcp'
import type { McpSetup } from '../../common/automation/mcp'
import { AutomationFault, isRecord, type AutomationContext } from '../../common/automation/protocol'
import type { OperationHandler } from './service'
import { getSettingsStore } from '../lib/store'
import { mcpLaunch } from './mcpConfig'
import { probeMcp } from './mcpProbe'
import JsonFileStore from '../lib/JsonFileStore'
import { phoneClient } from '../../automation/phoneClient'
import { DesktopWorkflow } from './desktopWorkflow'
import { Exploration } from './exploration'
import { openAndroidShop } from './androidExploration'
import { getCurrentDevice } from '../lib/devices'
import { desktopDeployment } from '../lib/deployment/desktop'
import { saveWorkflowReport } from './saveWorkflowReport'
import { workflowLogSource } from '../window/reportLogs'
import { pinRunRewind } from '../window/runRewind'
import { workflowFiles } from './workflowFiles'
import { mirrorRecording } from './mirrorRecording'
import { MirrorComparison } from './comparison'
import type { AutomationController } from './controller'
import type { TapGroup } from './tapGroup'
import { getMergedMirrorWindow, mergedDeviceKey, mergedTapChoices, pinMergedTile } from '../window/mergedMirrors'
import { MergedVideo } from './mergedVideo'
import { VirtualCamera } from './virtualCamera'
import { cameraAvailability, openCamera } from '../lib/cameraProcess'
import { t } from 'common/util'
import type { RecordingSource } from './recordingLayout'
import type { PageReaderFactory } from './workflowPages'
import type { WorkflowSampler } from './workflowPerformance'

export function initMcpDesktop(
  contents: WebContents,
  instanceId: string,
  activity: McpSetup['activity'],
  controller: AutomationController,
  recordingSource: (key: string, forPages?: boolean) => RecordingSource | undefined,
  taps: TapGroup,
  register: (name: string, handler: OperationHandler) => void,
  clearActivity: () => void,
  createSampler?: () => WorkflowSampler,
  pageReader?: PageReaderFactory,
) {
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  function owner(e: IpcMainInvokeEvent) {
    if (
      contents.isDestroyed() ||
      e.sender !== contents ||
      e.senderFrame !== contents.mainFrame ||
      e.senderFrame?.url !== url
    )
      throw Error('Invalid MCP settings caller')
  }
  const script = path.resolve(__dirname, '../cli/mcp.cjs')
  const profile = getUserDataPath('')
  const runtime = {
    profile,
    script,
    executable: process.execPath,
    packaged: app.isPackaged && path.basename(path.dirname(path.dirname(script))) === 'app.asar',
  }
  const settings = getSettingsStore()
  function current() {
    const value = settings.get('mcp')
    return validPreferences(value) ? value : defaultMcpPreferences
  }
  async function ready() {
    try {
      const result = await callAutomation(
        {
          apiVersion: 1,
          requestId: randomUUID(),
          clientId: 'desktop-check',
          operation: 'doctor',
          params: {},
          timeoutMs: 2000,
        },
        {
          profilePath: profile,
          deadline: Date.now() + 2000,
          signal: new AbortController().signal,
        },
      )
      return (
        result.ok &&
        isRecord(result.data) &&
        result.data.instanceId === instanceId &&
        result.data.pid === process.pid &&
        result.data.ready === true
      )
    } catch {
      return false
    }
  }
  const workspace = BrowserWindow.fromWebContents(contents)
  const exploration = new Exploration(
    () => current().mode === 'automation' && current().input,
    () => !contents.isDestroyed() && contents.mainFrame.url === url &&
      !!workspace?.isVisible() && !workspace.isMinimized(),
    {
      enabled: () => current().platforms.includes('android'),
      open: (target, signal) => openAndroidShop(target, getCurrentDevice, signal),
    },
  )
  register('workflow.explore', async (params, context) => {
    if (contents.isDestroyed() || contents.mainFrame.url !== url || context.clientRole !== 'workflow')
      throw new AutomationFault('UNAVAILABLE', 'Open the desktop workspace first')
    return exploration.client(params, context.clientId)
  })
  ipcMain.handle('exploreShop', (e, value) => {
    owner(e)
    return exploration.desktop(value)
  })
  const leaveShop = () => exploration.reset('foreground')
  workspace?.on('hide', leaveShop)
  workspace?.on('minimize', leaveShop)
  ipcMain.handle('mcpSetup', async (e, value?: unknown, command?: unknown): Promise<McpSetup> => {
    owner(e)
    if (command !== undefined) {
      if (value !== undefined || command !== 'clear-activity') throw Error('Invalid MCP settings action')
      clearActivity()
    }
    if (value !== undefined) {
      if (!validPreferences(value)) throw Error('Invalid MCP preferences')
      flows.reviews.reset()
      flows.analyses.reset()
      exploration.reset('permission')
      settings.set('mcp', value)
    }
    const preferences = current()
    const { configuration, names } = mcpLaunch(runtime, preferences)
    const [available, service] = await Promise.all([
      stat(script).then(
        (file) => file.isFile(),
        () => false,
      ),
      ready(),
    ])
    return {
      preferences,
      configuration,
      available,
      packaged: runtime.packaged,
      ready: service,
      tools: names.length,
      pendingDrafts: flows.pendingDrafts,
      activity: activity.slice(),
    }
  })
  const deployment = desktopDeployment(contents, new JsonFileStore(getUserDataPath('data/project-packages.json')))
  const flows = new DesktopWorkflow({
    deployment,
    createSampler,
    baselineDirectory: getUserDataPath('data/checkpoint-baselines'),
    reviewPlatforms: () => {
      const preferences = current()
      return preferences.mode === 'automation' ? preferences.platforms : []
    },
    ready,
    logs: workflowLogSource(contents),
    pinRewind: pinRunRewind,
    draftAccess: () => {
      const preferences = current()
      return preferences.mode === 'automation' ? policyFor(preferences).allow : []
    },
    call: phoneClient(profile),
    recorder: mirrorRecording,
    readCheckpoint: Object.assign(
      (id: string, context: AutomationContext) => controller.checkpoint(id, context),
      { pin: (id: string, context: AutomationContext) => controller.checkpointPin(id, context) },
    ),
    recordingSource, pageReader,
    orientation: device => controller.mirrorOrientation(device),
    canRecord: (device) => controller.sessions.canRecord(device),
    store: new JsonFileStore(getUserDataPath('data/phone-workflows.json')),
    historyStore: new JsonFileStore(getUserDataPath('data/phone-workflow-history.json')),
  })
  // Only the main window can inspect, edit or commit a proposal.
  register('workflow.draft', async (params, context) => {
    if (contents.isDestroyed() || contents.mainFrame.url !== url)
      throw new AutomationFault('UNAVAILABLE', 'Open the desktop workspace first')
    return flows.submitDraft(params, context.clientId)
  })
  register('workflow.review', async (params, context) => {
    if (contents.isDestroyed() || contents.mainFrame.url !== url || context.clientRole !== 'workflow')
      throw new AutomationFault('UNAVAILABLE', 'Open the desktop workspace first')
    return flows.reviews.client(params, context.clientId)
  })
  register('workflow.analysis', async (params, context) => {
    if (contents.isDestroyed() || contents.mainFrame.url !== url || context.clientRole !== 'workflow')
      throw new AutomationFault('UNAVAILABLE', 'Open the desktop workspace first')
    return flows.analyses.client(params, context.clientId)
  })
  const comparison = new MirrorComparison(controller)
  let sharing: WebContents | undefined
  const camera = new VirtualCamera({
    availability: cameraAvailability,
    open: openCamera,
    pin({ key, id }) {
      if (!workspace?.isVisible() || workspace.isMinimized()) return
      const column = controller.videoColumn(key, id, 'camera')
      if (!column) return
      const sender = column.contents
      return {
        current: () => !workspace.isDestroyed() && workspace.isVisible() && !workspace.isMinimized() &&
          !contents.isDestroyed() && contents.mainFrame.url === url && column.current(),
        read: column.read,
        indicate(active) {
          sharing = active ? sender : undefined
          if (!sender.isDestroyed()) sender.send('virtualCameraActive', active)
        },
      }
    },
    publish(status) {
      if (!contents.isDestroyed() && contents.mainFrame.url === url) contents.send('virtualCameraStatus', status)
    },
  })
  ipcMain.handle('virtualCamera', (event, request) => {
    owner(event)
    return camera.handle(request)
  })
  ipcMain.handle('stopVirtualCamera', event => {
    if (event.sender === sharing && event.senderFrame === event.sender.mainFrame) return camera.stop()
  })
  const stopCamera = () => { void camera.stop() }
  workspace?.on('hide', stopCamera)
  workspace?.on('minimize', stopCamera)
  workspace?.on('unresponsive', stopCamera)
  const recordingTiles = new Set<WebContents>()
  const video = new MergedVideo({
    async choose() {
      if (!workspace?.isVisible() || workspace.isMinimized()) throw Error('Workspace unavailable')
      const result = await dialog.showSaveDialog(workspace, {
        defaultPath: 'scrcpy-plus.webm',
        filters: [{ name: t('mergedVideoFile'), extensions: ['webm'] }],
        properties: ['showOverwriteConfirmation'],
      })
      if (!result.canceled && workspace.isVisible() && !workspace.isMinimized()) return result.filePath
    },
    pin({ key, id }) {
      const tile = pinMergedTile(key, 'video')
      const column = controller.videoColumn(key, id)
      if (!tile || !column) return
      const sender = column.contents
      return {
        current: () => tile() && column.current() && mergedDeviceKey(sender) === key,
        read: column.read,
        indicate(active) {
          if (active) recordingTiles.add(sender)
          else recordingTiles.delete(sender)
          if (!sender.isDestroyed()) sender.send('mergedVideoActive', active)
        },
      }
    },
  })
  ipcMain.handle('mergedVideo', (event, request) => {
    owner(event)
    return video.handle(request)
  })
  const stopVideo = () => {
    if (recordingTiles.size && !contents.isDestroyed()) contents.send('finishMergedVideo')
  }
  const hideVideo = () => { void video.hide(stopVideo).catch(() => {}) }
  workspace?.on('hide', hideVideo)
  workspace?.on('minimize', hideVideo)
  ipcMain.handle('stopMergedVideo', event => {
    if (event.senderFrame === event.sender.mainFrame && recordingTiles.has(event.sender)) stopVideo()
  })
  let host: BrowserWindow | undefined
  const stopTaps = () => {
    host?.removeListener('close', stopTaps)
    host = undefined
    taps.reset()
  }
  workspace?.on('hide', stopTaps)
  workspace?.on('minimize', stopTaps)
  ipcMain.handle('chooseTapPrimary', e => {
    const key = mergedDeviceKey(e.sender)
    if (!key || e.sender.mainFrame !== e.senderFrame || !workspace || workspace.isDestroyed()) return
    if (workspace.isMinimized()) workspace.restore()
    workspace.show()
    workspace.focus()
    contents.send('chooseTapPrimary', key)
  })
  ipcMain.handle('syncTap', (e, value: unknown) => {
    owner(e)
    if (isRecord(value) && value.command === 'choices') return { rows: [], choices: mergedTapChoices() }
    if (!workspace?.isVisible() || workspace.isMinimized()) stopTaps()
    const merged = getMergedMirrorWindow()
    if (host && merged !== host) stopTaps()
    if (isRecord(value) && value.command === 'start') {
      if (!merged || !workspace?.isVisible() || workspace.isMinimized())
        return { rows: [], stopped: true }
      if (!host) {
        host = merged
        host.once('close', stopTaps)
      }
    }
    return taps.handle(value)
  })
  const reset = () => {
    stopCamera()
    leaveShop()
    stopTaps()
    void video.reset().catch(() => {})
    comparison.reset()
    deployment.reset()
    flows.reset()
  }
  contents.on('render-process-gone', reset)
  contents.on('destroyed', reset)
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) reset()
  })
  ipcMain.handle('compareMirror', (e, value: unknown) => {
    owner(e)
    return comparison.handle(value)
  })
  // Direct IPC keeps script parameters and input bindings out of the general logger.
  ipcMain.handle('projectDeployment', (e, value: unknown) => {
    owner(e)
    return deployment.handle(value)
  })
  ipcMain.handle('phoneWorkflow', (e, value: unknown) => {
    owner(e)
    const checkOwner = () => owner(e)
    const source = isRecord(value) && value.command === 'save-visual-report' ? 'visual' : 'workflow'
    return flows.handle(
      value,
      (html, checkLogs) => saveWorkflowReport(contents, html, () => {
        checkOwner()
        checkLogs?.()
      }, source),
      workflowFiles(contents, checkOwner),
    )
  })
  let testing = false
  ipcMain.handle('testMcp', async (e) => {
    owner(e)
    if (testing) throw Error('Connection test in progress')
    testing = true
    try {
      const launch = mcpLaunch(runtime, current())
      if (!(await ready())) return { ok: false, tools: 0 }
      const ok = await probeMcp(launch, instanceId)
      return { ok, tools: ok ? launch.names.length : 0 }
    } catch {
      return { ok: false, tools: 0 }
    } finally {
      testing = false
    }
  })
  return async () => {
    const stopped = camera.stop()
    leaveShop()
    await Promise.all([video.reset(), stopped])
  }
}
