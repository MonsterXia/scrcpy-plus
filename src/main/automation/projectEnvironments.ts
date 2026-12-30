// SPDX-License-Identifier: MIT
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { parseEnvironment } from '../../common/automation/projectEnvironment'
import { parseDataset } from '../../common/automation/projectDataset'
import type { LibraryStore } from './workflowLibrary'
import { workflowSuites } from './workflowSuites'

const maxItems = 30

function readList<T extends { id: string; name: string }>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > maxItems) invalid()
  const items = Array.from(value, parse)
  if (new Set(items.map(item => item.id)).size !== items.length ||
      new Set(items.map(item => item.name)).size !== items.length) invalid()
  return items
}

export function projectEnvironments(store: LibraryStore, request: Record<string, unknown>) {
  const stored = store.getForUpdate ? store.getForUpdate('environments') : store.get('environments')
  const data = stored === undefined || Array.isArray(stored)
    ? { version: 2, profiles: stored ?? [], datasets: [] } : stored
  if (!isRecord(data) || data.version !== 2 ||
      Object.keys(data).some(key => !['version', 'profiles', 'datasets'].includes(key))) invalid()
  const environments = readList(data.profiles, parseEnvironment)
  const datasets = readList(data.datasets, parseDataset)
  if (request.command === 'environment-save') {
    const next = parseEnvironment(request.environment)
    const index = environments.findIndex(item => item.id === next.id)
    const previous = request.previous === undefined ? undefined : parseEnvironment(request.previous)
    if (JSON.stringify(previous) !== JSON.stringify(environments[index]) ||
        environments.some(item => item.id !== next.id && item.name === next.name))
      throw new AutomationFault('BUSY', 'Environment changed or name taken')
    if (index < 0) environments.push(next)
    else environments[index] = next
    if (environments.length > maxItems) invalid()
    if (request.dataset !== undefined) {
      const dataset = parseDataset(request.dataset)
      if (dataset.id !== next.datasetId || datasets.length >= maxItems) invalid()
      if (datasets.some(item => item.id === dataset.id || item.name === dataset.name))
        throw new AutomationFault('BUSY', 'Dataset already exists')
      datasets.push(dataset)
    }
    // Keep missing references visible for rebinding, but never save one.
    if (next.datasetId && !datasets.some(item => item.id === next.datasetId)) invalid()
    if (next.suiteId && !workflowSuites(store, { command: 'suite-list' }).suites.some(item => item.id === next.suiteId))
      invalid()
    // Commit the optional dataset and its link together. Legacy profiles
    // without datasets keep their original on-disk shape.
    store.set('environments', datasets.length ? { version: 2, profiles: environments, datasets } : environments)
  }
  return { environments, datasets }
}
