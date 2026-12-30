// SPDX-License-Identifier: MIT
import { AutomationFault, invalid } from '../../common/automation/protocol'
import { parseEnvironment } from '../../common/automation/projectEnvironment'
import type { LibraryStore } from './workflowLibrary'

export function projectEnvironments(store: LibraryStore, request: Record<string, unknown>) {
  const stored = store.getForUpdate ? store.getForUpdate('environments') : store.get('environments')
  if (stored !== undefined && !Array.isArray(stored)) invalid()
  const environments = (stored ?? []).map(parseEnvironment)
  if (request.command === 'environment-save') {
    const next = parseEnvironment(request.environment)
    const index = environments.findIndex(item => item.id === next.id)
    const previous = request.previous === undefined ? undefined : parseEnvironment(request.previous)
    if (JSON.stringify(previous) !== JSON.stringify(environments[index]) ||
        environments.some(item => item.id !== next.id && item.name === next.name))
      throw new AutomationFault('BUSY', 'Environment changed or name taken')
    if (index < 0) environments.push(next)
    else environments[index] = next
    if (environments.length > 30) invalid()
    store.set('environments', environments)
  }
  return { environments }
}
