// SPDX-License-Identifier: MIT
import { clientRole } from '../../automation/clientIdentity'
import { isWorkflowEmulator, workflowEmulatorSerial } from '../../common/automation/workflowEmulator'
import type { AutomationContext } from '../../common/automation/protocol'
import type { DeviceDiscovery } from '../../common/types'

// Do not fold workflow-only aliases into phone selection, workspace tools,
// or the ordinary inventory. A controller must explicitly request this key.
export function workflowDevices(discovery: DeviceDiscovery) {
  const rows = discovery.workflowEmulators ?? []
  return rows.filter(row => isWorkflowEmulator(row) &&
    !discovery.targets.some(other => other.key === row.key) &&
    rows.filter(other => other.key === row.key || other.connectionId === row.connectionId).length === 1)
}

const scriptTools = new Set(['sessions.start', 'apps.list', 'apps.info', 'apps.top', 'apps.start', 'layout.dump'])

export function emulatorOperations(enabled: Set<string>) {
  return new Set([...enabled].filter(name => scriptTools.has(name) || name === 'screen.capture' || name.startsWith('input.')))
}

export function operationTargets(discovery: DeviceDiscovery, key: unknown, operation: string, context: AutomationContext) {
  if (!workflowEmulatorSerial(key)) return discovery.targets
  if (clientRole(context) !== 'workflow' || !scriptTools.has(operation)) return []
  return workflowDevices(discovery)
}
