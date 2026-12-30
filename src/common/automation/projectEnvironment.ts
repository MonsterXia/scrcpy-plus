// SPDX-License-Identifier: MIT
import { invalid, isRecord } from './protocol'
import { androidId, parseProject, type WorkflowProject } from './workflowProject'
import type { Workflow } from './workflow'

// A desktop profile is never a field of a portable workflow or project.
export interface ProjectEnvironment {
  id: string
  name: string
  apps: WorkflowProject['apps']
  groupId?: string
  datasetId?: string
  suiteId?: string
}

export function isEnvironmentId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
}

export function parseEnvironment(value: unknown): ProjectEnvironment {
  if (!isRecord(value) || Object.keys(value).some(k => !['id', 'name', 'apps', 'groupId', 'datasetId', 'suiteId'].includes(k)) ||
    !isEnvironmentId(value.id) ||
    (value.suiteId !== undefined && !isEnvironmentId(value.suiteId)) ||
    (value.groupId !== undefined && !isEnvironmentId(value.groupId)) ||
    (value.datasetId !== undefined && !isEnvironmentId(value.datasetId)) ||
    typeof value.name !== 'string' || !value.name.trim() || value.name.length > 64 || /[\r\n\0]/.test(value.name)) invalid()
  const { apps } = parseProject({ apps: value.apps })
  if (!Object.keys(apps).length) invalid()
  return {
    id: value.id, name: value.name.trim(), apps,
    ...(value.groupId && { groupId: value.groupId }),
    ...(value.datasetId && { datasetId: value.datasetId }),
    ...(value.suiteId && { suiteId: value.suiteId }),
  }
}

// Always resolve from the original declaration, even after a switch. A→B→A
// cannot reverse a collision by guessing from display names or package prefixes.
export function resolveEnvironment(source: Workflow, environment: ProjectEnvironment): Workflow {
  const project = source.project
  if (!project) invalid()
  const apps: WorkflowProject['apps'] = {}
  for (const alias of Object.keys(project.apps)) {
    if (!Object.hasOwn(environment.apps, alias)) invalid()
    apps[alias] = { ...environment.apps[alias] }
  }
  function resource(id: string) {
    const [owner, suffix] = id.split(':id/')
    const matches = Object.keys(apps).filter(key => project?.apps[key].android === owner)
    const mapped = matches.length === 1 && apps[matches[0]].android
    if (!mapped) invalid()
    const result = mapped + ':id/' + suffix
    if (result.length > 255 || !androidId.test(result)) invalid()
    return result
  }
  const controls = project.controls && Object.fromEntries(Object.entries(project.controls).map(([key, selectors]) => {
    const android = selectors.android
    return [key, android && 'resourceId' in android
      ? { ...selectors, android: { resourceId: resource(android.resourceId) } } : selectors]
  }))
  const steps = source.steps.map(step => {
    if ('name' in step) invalid()
    if ('resourceId' in step) return { ...step, resourceId: resource(step.resourceId) }
    return step
  })
  return { ...source, project: parseProject({ ...project, apps, ...(controls && { controls }) }), steps }
}
