// SPDX-License-Identifier: MIT
import { app, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { ReportDetails, ReportEnvironment, ReportPreview } from 'common/problemReport'
import { mirrorOwner } from 'share/main/lib/window'
import { writeFileAtomically } from 'share/main/lib/writeFileAtomically'
import { isCaptureDocument, reportSource as harmonySource } from './screencast'
import { nativeMirrors } from './nativeMirror'
import { IosMirror } from '../lib/devices/ios'
import type { AndroidMirror } from '../lib/devices/android'
import type { ITarget } from 'common/types'
import { androidEnvironment, iosEnvironment, harmonyEnvironment } from '../lib/reportEnvironment'
import { reportActions } from '../automation/reportActions'
import { logsCurrent, registerReportLogs } from './reportLogs'
import { t } from 'common/util'

export interface ReportSource {
  connected: () => boolean
  target: ITarget
  backend?: AndroidMirror | IosMirror
}

export function reportDocument({ text, screenshot }: ReportPreview) {
  if (typeof text !== 'string' || !text || text.length > 4 * 1024 * 1024)
    throw Error('Invalid report text')
  if (screenshot !== undefined && (typeof screenshot !== 'string' ||
    screenshot.length > 64 * 1024 * 1024 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(screenshot)))
    throw Error('Invalid report image')
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Scrcpy Plus</title>
<style>body{margin:2em auto;max-width:52em;padding:0 1em}pre{font:1em/1.6 system-ui;white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}</style>
<pre>${escaped}</pre>${screenshot ? `<img alt="" src="${screenshot}">` : ''}`
}

function source(event: IpcMainInvokeEvent) {
  return isCaptureDocument(event.sender) ? harmonySource(event) : nativeMirrors.reportSource(event)
}

async function environment({ target, backend }: ReportSource, signal: AbortSignal) {
  if (backend instanceof IosMirror) return iosEnvironment(target, backend.client, signal)
  if (backend?.reportAdb) return androidEnvironment(target, backend.reportAdb, signal)
  if (!backend) return harmonyEnvironment(target, signal)
  return {}
}

export function registerProblemReports() {
  registerReportLogs(source)
  ipcMain.handle('setReportRecording', (event, enable: boolean) => {
    const origin = source(event)
    if (enable === true) return reportActions.start(event.sender, origin.connected)
    reportActions.stop(event.sender)
    return false
  })
  ipcMain.handle('reportDetails', async (event): Promise<ReportDetails> => {
    const origin = source(event)
    const history = reportActions.snapshot(event.sender)
    const client = app.getVersion()
    const signal = AbortSignal.timeout(6000)
    const expired = new Promise<ReportEnvironment>(resolve =>
      signal.addEventListener('abort', () => resolve({}), { once: true }))
    const data = origin.connected()
      ? await Promise.race([environment(origin, signal).catch(() => ({})), expired]) : {}
    if (!origin.connected()) return { client, disconnected: true }
    const details: ReportDetails = { ...data, client, disconnected: false }
    if (history && reportActions.valid(event.sender, history.token)) details.history = history
    return details
  })

  ipcMain.handle('saveProblemReport', async (event, preview: ReportPreview) => {
    const owner = mirrorOwner(event.sender)
    const frame = event.senderFrame
    if (!owner || !frame || frame !== event.sender.mainFrame) throw Error('Invalid report sender')
    if (!reportActions.valid(event.sender, preview.actionToken) || !logsCurrent(event.sender, preview.logToken)) return 'expired'
    const html = reportDocument(preview)
    const { filePath, canceled } = await dialog.showSaveDialog(owner.mirrorHost ?? owner, {
      defaultPath: 'scrcpy-plus-report.html',
      filters: [{ name: t('reportFile'), extensions: ['html'] }],
      properties: ['showOverwriteConfirmation'],
    })
    if (canceled || !filePath || mirrorOwner(event.sender) !== owner || frame !== event.sender.mainFrame) return false
    if (!reportActions.valid(event.sender, preview.actionToken) || !logsCurrent(event.sender, preview.logToken)) return 'expired'
    await writeFileAtomically(filePath, html)
    return true
  })
}
