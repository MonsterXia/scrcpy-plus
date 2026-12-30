// SPDX-License-Identifier: MIT
import type { WorkflowVariableRow } from './desktopWorkflow'
import { invalid, isRecord } from './protocol'

export const variablePattern = '^[A-Za-z][A-Za-z0-9_]{0,47}$'
const validVariable = new RegExp(variablePattern)

export function isVariableName(value: unknown) {
  return typeof value === 'string' && validVariable.test(value) && value !== 'constructor'
}

function validValues(names: readonly string[], values: unknown): values is Record<string, string> {
  return isRecord(values) && Object.prototype.toString.call(values) === '[object Object]' &&
    Object.entries(values).every(([key, value]) =>
      names.includes(key) && typeof value === 'string' && value.length > 0 &&
      value.length <= 16384 && !value.includes('\0'))
}

// The editor and IPC parser check the same table. Only the reason category
// may appear in errors, never a supplied label, target or variable value.
export function variableRowError(
  names: readonly string[],
  devices: readonly string[],
  variables: unknown,
  rows: unknown,
): 'name' | 'device' | 'value' | undefined {
  if (!names.length || !validValues(names, variables)) return 'value'
  if (!Array.isArray(rows) || !devices.length || rows.length !== devices.length) return 'device'
  const remaining = new Set(devices)
  const labels = new Set<string>()
  for (const row of rows) {
    if (!isRecord(row) || typeof row.name !== 'string' || /\p{Cc}/u.test(row.name)) return 'name'
    const name = row.name.trim()
    if (!name || name.length > 48 || labels.has(name)) return 'name'
    labels.add(name)
    if (typeof row.device !== 'string' || !row.device.trim() || !remaining.delete(row.device)) return 'device'
    const values = row.values
    if (Object.keys(row).some(key => !['name', 'device', 'values'].includes(key)) ||
        !validValues(names, values) ||
        names.some(key => !Object.hasOwn(values, key) && !Object.hasOwn(variables, key))) return 'value'
  }
}

export function variableBindings(names: string[], devices: string[], variables: unknown, rows: unknown) {
  if (rows === undefined) {
    if (!validValues(names, variables) || Object.keys(variables).length !== names.length)
      invalid('Supply exactly the named input variables: ' + names.join(', '))
    return { variables: { ...variables } }
  }
  if (!validValues(names, variables) || !Array.isArray(rows) || variableRowError(names, devices, variables, rows))
    invalid('Invalid workflow variable rows')
  // Snapshot every device before service startup. Neither row order nor
  // completion order can change the assignment, and no row labels survive.
  return {
    variables: {},
    variablesByDevice: new Map(rows.map((row: WorkflowVariableRow) =>
      [row.device, { ...variables, ...row.values }] as const)),
  }
}
