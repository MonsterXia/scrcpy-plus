// SPDX-License-Identifier: MIT
import { phonePlatforms } from './phone'
import { invalid, isRecord } from './protocol'
import type { Workflow } from './workflow'

// This is a portable reference for the reader, never an execution permission.
// Indices describe the original selection even after the recipient edits it.
const platforms = [...phonePlatforms, 'unknown'] as const
const fields = ['issueId', 'platform', 'total', 'indices', 'uncertain']
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export interface Reproduction {
  issueId: string
  platform: typeof platforms[number]
  total: number
  indices: number[]
  uncertain: boolean
}

export function parseIssueId(value: unknown) {
  if (typeof value !== 'string' || !uuid.test(value)) invalid()
  return value
}

export function reproductionSchema(limit: number) {
  const index = { type: 'integer', minimum: 1, maximum: limit }
  return {
    type: 'object',
    additionalProperties: false,
    required: fields,
    properties: {
      issueId: { type: 'string', pattern: uuid.source },
      platform: { type: 'string', enum: platforms },
      total: index,
      indices: { type: 'array', minItems: 1, maxItems: limit, uniqueItems: true, items: index },
      uncertain: { type: 'boolean' },
    },
  }
}

export function parseReproduction(value: unknown, limit: number): Reproduction {
  if (!isRecord(value) || Object.keys(value).some(k => !fields.includes(k))) invalid()
  const { total, indices, uncertain } = value
  const platform = platforms.find(p => p === value.platform)
  if (!platform || typeof uncertain !== 'boolean' ||
      typeof total !== 'number' || !Number.isInteger(total) || total < 1 || total > limit ||
      !Array.isArray(indices) || !indices.length || indices.length > total) invalid()
  let previous = 0
  for (const i of indices) {
    if (!Number.isInteger(i) || i <= previous || i > total) invalid()
    previous = i
  }
  return { issueId: parseIssueId(value.issueId), platform, total, indices: [...indices], uncertain }
}

// Only the editor's versioned script is an input here. Never use run bindings,
// device rows, captured frames, log text or failure messages to build a file.
export function reproductionScript(source: Workflow, selection: Reproduction): Workflow {
  const names = new Map<string, string>()
  const rename = (key: string) => {
    const variable = names.get(key) ?? 'input' + (names.size + 1)
    names.set(key, variable)
    return variable
  }
  const apps = new Set<string>()
  const controls = new Set<string>()
  const steps = selection.indices.map(index => {
    const step = source.steps[index - 1]
    if ('app' in step) apps.add(step.app)
    if ('control' in step) controls.add(step.control)
    // Share the renaming map so a link placeholder cannot accidentally
    // alias the next typed value in a portable reproduction.
    if (step.action === 'open_link')
      return { ...step, url: step.url.replace(/\{(\w+)\}/g, (_, name: string) => '{' + rename(name) + '}') }
    if (step.action === 'type') return { ...step, variable: rename(step.variable) }
    return step
  })
  const mappings = Object.entries(source.project?.apps ?? {}).filter(([key]) => apps.has(key))
  const selectors = Object.entries(source.project?.controls ?? {}).filter(([key]) => controls.has(key))
  return {
    version: 1,
    reproduction: selection,
    ...((mappings.length || selectors.length) && { project: {
      apps: Object.fromEntries(mappings),
      ...(selectors.length && { controls: Object.fromEntries(selectors) }),
    } }),
    steps,
  }
}
