// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { constants } from 'node:fs'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import type { WorkflowResponse } from '../../common/automation/desktopWorkflow'
import { MAX_REQUEST_BYTES } from '../../common/automation/protocol'
import { parseWorkflow, type Workflow } from '../../common/automation/workflow'
import { HostFilePublishError, publishDownloadedFile } from '../../common/hostFilePublish'
import { t } from '../../common/util'

async function readScript(filePath: string): Promise<WorkflowResponse> {
  const file = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > MAX_REQUEST_BYTES) return { error: 'INVALID_ARGUMENT' }
    // The inclusive end checks one extra byte even if the file grows after stat.
    const bytes = await buffer(file.createReadStream({ end: MAX_REQUEST_BYTES, autoClose: false }))
    if (bytes.length > MAX_REQUEST_BYTES) return { error: 'INVALID_ARGUMENT' }
    try {
      const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      return { imported: parseWorkflow(JSON.parse(json)) }
    } catch {
      return { error: 'INVALID_ARGUMENT' }
    }
  } finally {
    await file.close()
  }
}

// Only the main window's native dialogs supply paths. Never return them to
// the editor, even for a failed read, a cancelled save or a name collision.
export function workflowFiles(contents: WebContents, checkOwner: () => void) {
  function parent() {
    const window = BrowserWindow.fromWebContents(contents)
    if (!window || window.isDestroyed()) throw Error('Window unavailable')
    return window
  }
  const filters = () => [{ name: t('flowJsonFile'), extensions: ['json'] }]
  return {
    checkOwner,
    async selectProject(importing: boolean) {
      const { canceled, filePaths } = await dialog.showOpenDialog(parent(), importing
        ? { properties: ['openFile'], filters: filters() }
        : { properties: ['openDirectory', 'createDirectory'] })
      if (canceled) return
      checkOwner()
      if (filePaths.length !== 1 || !filePaths[0]) throw Error('No project selected')
      return filePaths[0]
    },
    async importFile(): Promise<WorkflowResponse> {
      const { canceled, filePaths } = await dialog.showOpenDialog(parent(), {
        properties: ['openFile'],
        filters: filters(),
      })
      if (canceled) return {}
      checkOwner()
      if (filePaths.length !== 1 || !/\.json$/i.test(filePaths[0])) return { error: 'INVALID_ARGUMENT' }
      const result = await readScript(filePaths[0])
      checkOwner()
      return result
    },
    async exportFile(script: Workflow): Promise<WorkflowResponse> {
      const { canceled, filePath } = await dialog.showSaveDialog(parent(), {
        defaultPath: 'scrcpy-plus-workflow.json',
        filters: filters(),
      })
      if (canceled || !filePath) return { exportStatus: 'cancelled' }
      checkOwner()
      if (!/\.json$/i.test(filePath)) return { error: 'INVALID_ARGUMENT' }
      const staging = await mkdtemp(path.join(path.dirname(filePath), '.scrcpy-plus-export-'))
      try {
        const temporary = path.join(staging, 'workflow')
        await writeFile(temporary, JSON.stringify(script, null, 2) + '\n', {
          flag: 'wx', mode: 0o600, flush: true,
        })
        checkOwner()
        await publishDownloadedFile(temporary, filePath, new AbortController().signal)
        return { exportStatus: 'saved' }
      } catch (error) {
        if (error instanceof HostFilePublishError && error.code === 'exists') return { error: 'BUSY' }
        throw error
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => {})
      }
    },
  }
}
