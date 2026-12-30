// SPDX-License-Identifier: MIT
import { invalid, isRecord, MAX_REQUEST_BYTES } from './protocol'
import { isEnvironmentId } from './projectEnvironment'
import { isVariableName, maxDevices, maxSteps } from './workflow'

// Local datasets contain ordinary cells and only the names of sensitive
// variables. Device assignments and temporary overrides belong to a run.
export interface ProjectDataset {
  id: string
  name: string
  sensitive: string[]
  rows: { name: string; values: Record<string, string> }[]
}

function label(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /\p{Cc}/u.test(value)) invalid()
  return value.trim()
}

function sameNames(actual: string[], expected: Set<string>) {
  return actual.length === expected.size && new Set(actual).size === actual.length &&
    actual.every(key => expected.has(key))
}

export function datasetMatches(dataset: ProjectDataset, names: string[]): boolean {
  const columns = new Set(names)
  return columns.size === names.length && dataset.rows.length > 0 &&
    dataset.rows.every(row => sameNames([...dataset.sensitive, ...Object.keys(row.values)], columns))
}

export function parseDataset(value: unknown): ProjectDataset {
  if (!isRecord(value) || Object.keys(value).some(k => !['id', 'name', 'sensitive', 'rows'].includes(k)) ||
      !isEnvironmentId(value.id) || !Array.isArray(value.sensitive) || value.sensitive.length > maxSteps ||
      !Array.isArray(value.rows) || !value.rows.length || value.rows.length > maxDevices) invalid()
  const sensitive = Array.from(value.sensitive, key => {
    if (typeof key !== 'string' || !isVariableName(key)) invalid()
    return key
  })
  const labels = new Set<string>()
  const rows = Array.from(value.rows, row => {
    if (!isRecord(row) || Object.keys(row).some(k => k !== 'name' && k !== 'values') ||
        !isRecord(row.values) || Object.prototype.toString.call(row.values) !== '[object Object]') invalid()
    const name = label(row.name, 48)
    if (labels.has(name)) invalid()
    labels.add(name)
    if (Object.keys(row.values).length + sensitive.length > maxSteps) invalid()
    const values: Record<string, string> = {}
    for (const [key, cell] of Object.entries(row.values)) {
      if (!isVariableName(key) || typeof cell !== 'string' || !cell || cell.length > 16384 || cell.includes('\0')) invalid()
      values[key] = cell
    }
    return { name, values }
  })
  const dataset = { id: value.id, name: label(value.name, 64), sensitive, rows }
  const names = [...sensitive, ...Object.keys(rows[0].values)]
  if (!names.length || !datasetMatches(dataset, names) ||
      new TextEncoder().encode(JSON.stringify(dataset)).length > MAX_REQUEST_BYTES) invalid()
  return dataset
}
