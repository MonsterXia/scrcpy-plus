// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  folderSubtree, type HomeProject, type SavedWorkflow, type LibraryCommand, type WorkflowFolder,
} from 'common/automation/desktopWorkflow'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './WorkflowLibrary.module.scss'

export type Entry = WorkflowFolder | SavedWorkflow
export type Library = { folders: WorkflowFolder[]; saved: SavedWorkflow[]; projects?: HomeProject[] }

export function parentOf(entry: Entry) {
  return ('id' in entry ? entry.parent : entry.folder) ?? ''
}

// These are labels, never file system paths. Escape separators in existing
// names so a single item named "a / b" is distinct from a nested item.
function segment(name: string) {
  return name.replace(/[\\/]/g, '\\$&')
}

export function libraryPaths(folders: WorkflowFolder[]) {
  const byId = new Map(folders.map(item => [item.id, item]))
  const paths = new Map([['', t('flowRoot')]])
  for (const item of folders) {
    const stack: WorkflowFolder[] = []
    let id = item.id
    while (!paths.has(id)) {
      const folder = byId.get(id)!
      stack.push(folder)
      id = parentOf(folder)
    }
    for (const folder of stack.reverse()) {
      paths.set(folder.id, paths.get(parentOf(folder)) + ' / ' + segment(folder.name))
    }
  }
  return paths
}

export function deletionMessage(folder: WorkflowFolder, library: Library, paths: Map<string, string>) {
  const branch = folderSubtree(library.folders, folder.id)
  const scripts = library.saved.filter(item => branch.has(parentOf(item)))
  const children = library.folders.filter(item => item.id !== folder.id && branch.has(item.id))
  return [
    t('flowDeleteFolderConfirm', { path: paths.get(folder.id) }),
    t('flowAffected', { folders: children.length, scripts: scripts.length }),
    ...children.map(item => paths.get(item.id) + ' /'),
    ...scripts.map(item => paths.get(parentOf(item)) + ' / ' + segment(item.name)),
  ].join('\n')
}

interface Props {
  library: Library
  paths: Map<string, string>
  entry?: Entry
  parent: string
  error?: string
  pending: boolean
  close: () => void
  save: (command: LibraryCommand, destination: string) => void
}

export const WorkflowLibraryEditor = observer(function WorkflowLibraryEditor({
  library, paths, entry, parent, pending, error, close, save,
}: Props) {
  const [input, setInput] = useState(entry?.name ?? '')
  const [destination, setDestination] = useState(parent)
  const name = input.trim()
  const folder = !entry || 'id' in entry
  const blocked = entry && 'id' in entry ? folderSubtree(library.folders, entry.id) : undefined
  const conflict = [...library.folders, ...library.saved].some(
    item => item !== entry && item.name === name && parentOf(item) === destination,
  )
  const disabled = pending || !name || conflict || (entry?.name === name && destination === parent)
  const submit = () => {
    if (disabled) return
    if (!entry) save({ command: 'new-folder', name, parent: destination }, destination)
    else if ('id' in entry) save({ command: 'edit-folder', id: entry.id, name, parent: destination }, destination)
    else save({ command: 'edit-script', name: entry.name, folder: parent, newName: name, destination }, destination)
  }
  return (
    <Dialog title={t(entry ? 'flowOrganize' : 'deviceFilesNewFolder')} onDismiss={pending ? undefined : close}
      footer={<DialogFooter>
        <button type="submit" form="workflow-entry" data-action="flow-entry-save" data-tone="primary" disabled={disabled}>
          {t('save')}
        </button>
        <button type="button" onClick={close} disabled={pending}>{t('cancel')}</button>
      </DialogFooter>}>
      <form id="workflow-entry" className={Style.editor} onSubmit={event => {
        event.preventDefault()
        submit()
      }}>
        <label>{t(folder ? 'flowFolderName' : 'flowName')}
          <input data-flow="entry-name" maxLength={64} value={input} onChange={e => setInput(e.currentTarget.value)} />
        </label>
        <label>{t('flowFolderDestination')}
          <select data-flow="destination" value={destination} onChange={e => setDestination(e.currentTarget.value)}>
            {[...paths].filter(([id]) => !blocked?.has(id)).map(([id, path]) =>
              <option key={id} value={id}>{path}</option>)}
          </select>
        </label>
        {(conflict || error) && <p role="alert">{conflict ? t('flowNameTaken') : error}</p>}
      </form>
    </Dialog>
  )
})
