// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { SavedWorkflow, WorkflowResponse } from '../../common/automation/desktopWorkflow'
import type { ProjectPreview } from '../../common/automation/projectFiles'
import { AutomationFault, invalid } from '../../common/automation/protocol'
import { readProject, selectScripts, writeProject } from './projectFiles'
import type { workflowFiles } from './workflowFiles'
import { importScripts, workflowLibrary, type LibraryStore } from './workflowLibrary'

function fields(value: Record<string, unknown>, ...keys: string[]) {
  if (Object.keys(value).some(key => key !== 'command' && !keys.includes(key))) invalid()
}

// One review belongs to the current desktop window. Commit by opaque ID, never
// by reading a changed file or accepting the renderer's copy of its contents.
export class ProjectTransfer {
  private pending?: { id: string; preview: Omit<ProjectPreview, 'id'>; entries?: SavedWorkflow[] }
  private busy = false
  private epoch = 0

  clear() {
    this.epoch++
    this.pending = undefined
  }

  async handle(
    request: Record<string, unknown>,
    store: LibraryStore,
    files?: ReturnType<typeof workflowFiles>,
  ): Promise<WorkflowResponse> {
    if (!files) invalid()
    if (this.busy) throw new AutomationFault('BUSY', 'Another review is pending')
    this.busy = true
    const epoch = this.epoch
    const owner = () => {
      files.checkOwner()
      if (epoch !== this.epoch) invalid()
    }
    try {
      const { command, id, folder } = request
      if (command === 'project-preview-export' || command === 'project-preview-import') {
        this.pending = undefined
        const token = randomUUID()
        if (command === 'project-preview-export') {
          fields(request, 'folder', 'scripts')
          const { saved } = workflowLibrary(store, { command: 'list' })
          const preview = selectScripts(saved, folder, request.scripts)
          this.pending = { preview, id: token }
        } else {
          fields(request)
          const file = await files.selectProject(true)
          if (!file) return {}
          owner()
          const { entries, preview } = await readProject(file)
          owner()
          this.pending = { entries, preview, id: token }
        }
        return { projectPreview: { id: token, ...structuredClone(this.pending.preview) } }
      }
      const review = this.pending
      if (!review || id !== review.id) invalid()
      if (command === 'project-discard') {
        fields(request, 'id')
        this.clear()
        return {}
      }
      if (command === 'project-save-import' && review.entries) {
        fields(request, 'id', 'folder', 'names')
        owner()
        const result = importScripts(store, folder, request.names, review.entries)
        this.clear()
        return result
      }
      if (command === 'project-save-export' && !review.entries) {
        fields(request, 'id')
        const parent = await files.selectProject(false)
        if (!parent) return { exportStatus: 'cancelled' }
        await writeProject(parent, review.preview, owner)
        this.clear()
        return { exportStatus: 'saved' }
      }
      invalid()
    } finally {
      this.busy = false
    }
  }
}
