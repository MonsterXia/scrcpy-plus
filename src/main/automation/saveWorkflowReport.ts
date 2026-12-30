// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { writeFileAtomically } from '../../share/main/lib/writeFileAtomically'
import { rememberQualityExport } from '../lib/qualityExports'

export async function saveWorkflowReport(
  contents: WebContents, html: string, checkOwner: () => void, source: 'workflow' | 'visual' = 'workflow',
) {
  const window = BrowserWindow.fromWebContents(contents)
  if (!window || window.isDestroyed()) throw Error('Window unavailable')
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: 'scrcpy-plus-report.html',
    filters: [{ name: 'HTML', extensions: ['html'] }],
    properties: ['showOverwriteConfirmation'],
  })
  if (canceled || !filePath) return false
  checkOwner()
  if (!/\.html$/i.test(filePath)) throw Error('Invalid report extension')
  await writeFileAtomically(filePath, html)
  rememberQualityExport(source, filePath)
  return true
}
