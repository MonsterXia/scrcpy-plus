// SPDX-License-Identifier: MIT
import { digestPattern, scriptVersion } from '../../automation/baselineFile'
import { maxSaved, type SavedWorkflow } from '../../common/automation/desktopWorkflow'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import type { Workflow } from '../../common/automation/workflow'
import type { SuiteItem, WorkflowSuite } from '../../common/automation/workflowSuite'
import { workflowLibrary, type LibraryStore } from './workflowLibrary'

export function suiteId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value))
    invalid()
  return value
}

function name(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || /[\r\n\0]/.test(value)) invalid()
  return value.trim()
}

function parseItem(value: unknown): SuiteItem {
  if (!isRecord(value) || Object.keys(value).some(k => !['folder', 'name', 'version'].includes(k)) ||
      typeof value.folder !== 'string' || !/^[a-zA-Z0-9_-]{0,64}$/.test(value.folder) ||
      typeof value.version !== 'string' || !digestPattern.test(value.version)) invalid()
  return { folder: value.folder, name: name(value.name), version: value.version }
}

function parseSuite(value: unknown): WorkflowSuite {
  if (!isRecord(value) || Object.keys(value).some(k => !['id', 'name', 'items'].includes(k)) ||
      !Array.isArray(value.items) || value.items.length < 2 || value.items.length > maxSaved) invalid()
  const items = Array.from(value.items, parseItem)
  if (new Set(items.map(item => item.folder + '\0' + item.name)).size !== items.length) invalid()
  return { id: suiteId(value.id), name: name(value.name), items }
}

function readSuites(store: LibraryStore) {
  const data = store.getForUpdate ? store.getForUpdate('suites') : store.get('suites')
  if (data === undefined) return []
  if (!Array.isArray(data) || data.length > maxSaved) invalid()
  const suites = Array.from(data, parseSuite)
  if (new Set(suites.map(row => row.id)).size !== suites.length ||
      new Set(suites.map(row => row.name)).size !== suites.length) invalid()
  return suites
}

function indexOf(saved: SavedWorkflow[], item: SuiteItem) {
  return saved.findIndex(entry => (entry.folder ?? '') === item.folder && entry.name === item.name)
}

function stale(): never {
  throw new AutomationFault('NOT_FOUND', 'Suite item changed or unavailable')
}

export function workflowSuites(store: LibraryStore, request: Record<string, unknown>) {
  const suites = readSuites(store)
  const library = workflowLibrary(store, { command: 'list' })
  const versions = library.saved.map(entry => scriptVersion(entry.script))
  // Keep stale references visible. Only a reviewed save can replace them.
  if (request.command === 'suite-save') {
    const next = parseSuite(request.suite)
    const previous = request.previous === undefined ? undefined : parseSuite(request.previous)
    const index = suites.findIndex(row => row.id === next.id)
    if (JSON.stringify(suites[index]) !== JSON.stringify(previous) ||
        suites.some(row => row.id !== next.id && row.name === next.name))
      throw new AutomationFault('BUSY', 'Suite changed or name taken')
    if (next.items.some(item => versions[indexOf(library.saved, item)] !== item.version)) stale()
    if (index < 0) suites.push(next)
    else suites[index] = next
    if (suites.length > maxSaved) invalid()
    store.set('suites', suites)
  }
  return { ...library, versions, suites }
}

export function suiteRun(store: LibraryStore, value: unknown, script: Workflow) {
  if (!isRecord(value) || Object.keys(value).some(k => !['id', 'item', 'token'].includes(k))) invalid()
  const id = suiteId(value.id)
  const item = parseItem(value.item)
  const token = value.token === undefined ? undefined : suiteId(value.token)
  if (scriptVersion(script) !== item.version) stale()
  const check = () => {
    const suite = readSuites(store).find(row => row.id === id)
    if (!suite?.items.some(row => row.folder === item.folder && row.name === item.name && row.version === item.version))
      stale()
    const { saved } = workflowLibrary(store, { command: 'list' })
    const entry = saved[indexOf(saved, item)]
    if (!entry || scriptVersion(entry.script) !== item.version) stale()
  }
  check()
  return { token, check }
}
