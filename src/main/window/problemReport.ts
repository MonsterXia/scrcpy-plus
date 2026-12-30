// SPDX-License-Identifier: MIT
import { app, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { ReportDetails, ReportEnvironment, ReportPreview } from 'common/problemReport'
import { mirrorOwner } from 'share/main/lib/window'
import { writeFileAtomically } from 'share/main/lib/writeFileAtomically'
import { isCaptureDocument, reportSource as harmonySource } from './screencast'
import { nativeMirrors } from './nativeMirror'
import { IosMirror } from '../lib/devices/ios'
import type { AndroidMirror } from '../lib/devices/android'
import type { MirrorTarget } from 'common/types'
import { androidEnvironment, iosEnvironment, harmonyEnvironment } from '../lib/reportEnvironment'
import { reportActions } from '../automation/reportActions'
import { logsCurrent, registerReportLogs } from './reportLogs'
import { offerRunRewind, registerRunRewind } from './runRewind'
import { t } from 'common/util'
import { reportDocument } from '../lib/reportDocument'
import { rememberQualityExport } from '../lib/qualityExports'

export interface ReportSource {
  guiSignal?: AbortSignal
  connected: () => boolean
  target: MirrorTarget
  backend?: AndroidMirror | IosMirror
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
  registerRunRewind()
  ipcMain.handle('setReportRecording', (event, enable: boolean) => {
    const origin = source(event)
    if (enable === true) return reportActions.start(event.sender, origin.connected)
    reportActions.stopRecording(event.sender)
    return false
  })
  ipcMain.handle('setReportRewind', (event, enable: boolean) => {
    const { sender, senderFrame } = event
    if (!senderFrame || sender.mainFrame !== senderFrame || !mirrorOwner(sender)) throw Error('Invalid report sender')
    const origin = source(event)
    const token = reportActions.setRewind(sender, enable === true
      ? () => !sender.isDestroyed() && sender.mainFrame === senderFrame && origin.connected()
      : undefined)
    if (token) offerRunRewind(sender, origin.target, token, reportActions.rewindFor(sender, token))
    return token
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
    if (history && reportActions.valid(event.sender, history.token)) {
      details.history = { ...history, platform: origin.target.platform }
    }
    return details
  })

  ipcMain.handle('saveProblemReport', async (event, preview: ReportPreview) => {
    const owner = mirrorOwner(event.sender)
    const frame = event.senderFrame
    if (!owner || !frame || frame !== event.sender.mainFrame) throw Error('Invalid report sender')
    const rewind = preview.rewind && reportActions.rewindFor(event.sender, preview.rewind.token)
    const current = () => (preview.rewind === undefined || rewind?.valid()) &&
      reportActions.valid(event.sender, preview.actionToken) && logsCurrent(event.sender, preview.logToken)
    if (!current()) return 'expired'
    const html = reportDocument(preview)
    const { filePath, canceled } = await dialog.showSaveDialog(owner.mirrorHost ?? owner, {
      defaultPath: 'scrcpy-plus-report.html',
      filters: [{ name: t('reportFile'), extensions: ['html'] }],
      properties: ['showOverwriteConfirmation'],
    })
    if (canceled || !filePath || mirrorOwner(event.sender) !== owner || frame !== event.sender.mainFrame) return false
    if (!current()) return 'expired'
    try {
      await writeFileAtomically(filePath, html, rewind?.signal)
    } catch {
      if (rewind?.signal.aborted) return 'expired'
      // Filesystem errors can include the chosen destination and staging paths.
      throw Error('Problem report save failed')
    }
    rememberQualityExport('mirror', filePath)
    return true
  })
}
