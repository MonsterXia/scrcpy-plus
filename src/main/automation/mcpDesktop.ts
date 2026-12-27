// SPDX-License-Identifier: MIT
import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { getUserDataPath, resolve } from 'share/main/lib/util'
import { callAutomation } from '../../automation/client'
import { defaultMcpPreferences, policyFor, validPreferences } from '../../common/automation/mcp'
import type { McpSetup } from '../../common/automation/mcp'
import { AutomationFault, isRecord } from '../../common/automation/protocol'
import type { OperationHandler } from './service'
import { getSettingsStore } from '../lib/store'
import { mcpLaunch } from './mcpConfig'
import { probeMcp } from './mcpProbe'
import JsonFileStore from '../lib/JsonFileStore'
import { phoneClient } from '../../automation/phoneClient'
import { DesktopWorkflow } from './desktopWorkflow'
import { saveWorkflowReport } from './saveWorkflowReport'
import { workflowLogSource } from '../window/reportLogs'
import { workflowFiles } from './workflowFiles'
import { mirrorRecording } from './mirrorRecording'
import { MirrorComparison } from './comparison'
import type { AutomationController } from './controller'
import type { TapGroup } from './tapGroup'
import { getMergedMirrorWindow, mergedDeviceKey, mergedTapChoices } from '../window/mergedMirrors'
import type { RecordingSource } from './recordingLayout'

export function initMcpDesktop(
  contents: WebContents,
  instanceId: string,
  activity: McpSetup['activity'],
  controller: AutomationController,
  recordingSource: (key: string) => RecordingSource | undefined,
  taps: TapGroup,
  register: (name: string, handler: OperationHandler) => void,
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
  ipcMain.handle('mcpSetup', async (e, value?: unknown): Promise<McpSetup> => {
    owner(e)
    if (value !== undefined) {
      if (!validPreferences(value)) throw Error('Invalid MCP preferences')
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
      activity: activity.slice(),
    }
  })
  const flows = new DesktopWorkflow({
    ready,
    logs: workflowLogSource(contents),
    draftAccess: () => {
      const preferences = current()
      return preferences.mode === 'automation' ? policyFor(preferences).allow : []
    },
    call: phoneClient(profile),
    recorder: mirrorRecording,
    readCheckpoint: (id, context) => controller.checkpoint(id, context),
    recordingSource,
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
  const comparison = new MirrorComparison(controller)
  const workspace = BrowserWindow.fromWebContents(contents)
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
    stopTaps()
    comparison.reset()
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
  ipcMain.handle('phoneWorkflow', (e, value: unknown) => {
    owner(e)
    const checkOwner = () => owner(e)
    return flows.handle(
      value,
      (html, checkLogs) => saveWorkflowReport(contents, html, () => {
        checkOwner()
        checkLogs?.()
      }),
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
}
