// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { folderSubtree, maxSaved } from '../../common/automation/desktopWorkflow'
import type { SavedWorkflow, WorkflowFolder } from '../../common/automation/desktopWorkflow'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { parseWorkflow, type Workflow } from '../../common/automation/workflow'
import { validGroupId } from '../../common/mirrorGroup'

export interface LibraryStore {
  get(key: string): unknown
  getForUpdate?(key: string): unknown
  set(key: string, value: unknown): void
}
type Library = { saved: SavedWorkflow[]; folders: WorkflowFolder[] }

function only(value: Record<string, unknown>, ...keys: string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) invalid()
}

function itemName(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || /[\r\n\0]/.test(value))
    invalid('Invalid name')
  return value.trim()
}

function folderId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) invalid()
  return value
}

function location(value: unknown) {
  return value === '' ? '' : folderId(value)
}

function scriptEntry(name: string, folder: string, script: Workflow, groupId: unknown): SavedWorkflow {
  if (groupId !== undefined && !validGroupId(groupId)) invalid()
  return { name, script, ...(folder && { folder }), ...(groupId && { groupId }) }
}

function checkLayout({ saved, folders }: Library) {
  // Every folder must be reachable exactly once, ruling out duplicate IDs,
  // missing parents and cycles, including a move into one's own subtree.
  const reachable = folderSubtree(folders, '')
  if (reachable.size !== folders.length + 1) invalid()
  const names = new Set<string>()
  function claim(name: string, parent = '') {
    if (!reachable.has(parent)) invalid()
    const key = parent + '\0' + name
    if (names.has(key)) throw new AutomationFault('BUSY', 'Name in use')
    names.add(key)
  }
  for (const folder of folders) claim(folder.name, folder.parent)
  for (const item of saved) claim(item.name, item.folder)
  if (saved.length > maxSaved) invalid()
}

function read(value: unknown): Library {
  // An existing array stays readable in place. Only an explicit mutation
  // can migrate it, together with the folder metadata, in a single write.
  const legacy = value === undefined || Array.isArray(value)
  const data = legacy ? { version: 2, folders: [], entries: value ?? [] } : value
  if (!isRecord(data) || data.version !== 2 || !Array.isArray(data.folders) ||
      !Array.isArray(data.entries) || data.entries.length > maxSaved) invalid()
  only(data, 'version', 'folders', 'entries')
  const folders = data.folders.map(entry => {
    if (!isRecord(entry)) invalid()
    only(entry, 'id', 'name', 'parent')
    const parent = entry.parent === undefined ? '' : location(entry.parent)
    return { id: folderId(entry.id), name: itemName(entry.name), ...(parent && { parent }) }
  })
  const saved = data.entries.map(entry => {
    if (!isRecord(entry)) invalid()
    only(entry, 'name', 'script', 'folder', 'groupId')
    const folder = entry.folder === undefined ? '' : location(entry.folder)
    return scriptEntry(itemName(entry.name), folder, parseWorkflow(entry.script), entry.groupId)
  })
  checkLayout({ saved, folders })
  return { saved, folders }
}

function editScript(saved: SavedWorkflow[], value: Record<string, unknown>) {
  const name = itemName(value.name)
  const folder = value.folder === undefined && value.command !== 'edit-script' ? '' : location(value.folder)
  const index = saved.findIndex(item => item.name === name && (item.folder ?? '') === folder)
  if (value.command === 'save') {
    only(value, 'command', 'name', 'script', 'replace', 'folder', 'groupId')
    if (value.replace !== undefined && typeof value.replace !== 'boolean') invalid()
    const item = scriptEntry(name, folder, parseWorkflow(value.script), value.groupId)
    if (index === -1) saved.push(item)
    else if (value.replace === true) saved[index] = item
    else throw new AutomationFault('BUSY', 'Name in use')
    return
  }
  if (index === -1) throw new AutomationFault('NOT_FOUND', 'Script unavailable')
  if (value.command === 'delete') {
    only(value, 'command', 'name', 'folder')
    saved.splice(index, 1)
  } else {
    only(value, 'command', 'name', 'folder', 'newName', 'destination')
    const destination = location(value.destination)
    const { script, groupId } = saved[index]
    saved[index] = scriptEntry(itemName(value.newName), destination, script, groupId)
  }
}

export function workflowLibrary(store: LibraryStore, value: Record<string, unknown>): Library {
  const library = read(store.getForUpdate ? store.getForUpdate('scripts') : store.get('scripts'))
  const { folders, saved } = library
  switch (value.command) {
    case 'list':
      only(value, 'command')
      return library
    case 'save':
    case 'edit-script':
    case 'delete':
      editScript(saved, value)
      break
    case 'new-folder':
    case 'edit-folder': {
      const create = value.command === 'new-folder'
      only(value, 'command', 'name', 'parent', ...(create ? [] : ['id']))
      const id = create ? randomUUID() : folderId(value.id)
      const parent = location(value.parent)
      const folder = { id, name: itemName(value.name), ...(parent && { parent }) }
      if (create) folders.push(folder)
      else {
        const index = folders.findIndex(item => item.id === id)
        if (index < 0) throw new AutomationFault('NOT_FOUND', 'Folder unavailable')
        folders[index] = folder
      }
      break
    }
    case 'delete-folder': {
      only(value, 'command', 'id', 'confirm')
      if (value.confirm !== true) invalid()
      const id = folderId(value.id)
      if (!folders.some(item => item.id === id)) throw new AutomationFault('NOT_FOUND', 'Folder unavailable')
      const removed = folderSubtree(folders, id)
      library.folders = folders.filter(item => !removed.has(item.id))
      library.saved = saved.filter(item => !removed.has(item.folder ?? ''))
      break
    }
    default:
      invalid()
  }
  return writeLibrary(store, library)
}

function writeLibrary(store: LibraryStore, library: Library) {
  checkLayout(library)
  store.set('scripts', library.folders.length
    ? { version: 2, folders: library.folders, entries: library.saved }
    : library.saved)
  return library
}

// Re-read at confirmation. A collision or invalid name rejects the whole import
// before the single store write, including changes made since preview.
export function importScripts(store: LibraryStore, folder: unknown, names: unknown, scripts: SavedWorkflow[]) {
  if (!Array.isArray(names) || !scripts.length || names.length !== scripts.length) invalid()
  const library = workflowLibrary(store, { command: 'list' })
  const parent = location(folder)
  scripts.forEach(({ script }, i) => {
    library.saved.push({ name: itemName(names[i]), script: parseWorkflow(script), ...(parent && { folder: parent }) })
  })
  return writeLibrary(store, library)
}
