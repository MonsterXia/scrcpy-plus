// SPDX-License-Identifier: MIT
import { invalid, isRecord } from './protocol'
import { appliesTo, phonePlatforms, type PhonePlatform } from './phone'
import type { Workflow } from './workflow'

export type AppMapping = Partial<Record<PhonePlatform, string>>
export interface WorkflowProject {
  apps: Record<string, AppMapping>
}
export interface ProjectIssue {
  device: string
  reason: 'missing-app' | 'unsupported'
  key?: string
}

const alias = /^(?!constructor$)[A-Za-z][A-Za-z0-9_]{0,47}$/
export const projectKey = { type: 'string', maxLength: 48, pattern: alias.source } as const
const identifier = {
  android: /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/,
  harmony: /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/,
  ios: /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)*$/,
}
const maxApps = 30
export const projectSchema = {
  type: 'object',
  required: ['apps'],
  additionalProperties: false,
  properties: {
    apps: {
      type: 'object',
      propertyNames: projectKey,
      maxProperties: maxApps,
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: Object.fromEntries(phonePlatforms.map(platform => [
          platform, { type: 'string', maxLength: 255, pattern: identifier[platform].source },
        ])),
      },
    },
  },
}

export function checkProjectKey(value: unknown) {
  if (typeof value !== 'string' || !alias.test(value)) invalid('Invalid project key')
}

export function parseProject(value: unknown): WorkflowProject {
  if (!isRecord(value) || Object.keys(value).some(k => k !== 'apps') ||
      !isRecord(value.apps) || Object.keys(value.apps).length > maxApps)
    invalid('Expected a project with up to 30 app mappings')
  const apps: Record<string, AppMapping> = {}
  for (const [key, mapping] of Object.entries(value.apps)) {
    checkProjectKey(key)
    if (!isRecord(mapping) || !Object.keys(mapping).length) invalid('Expected an app mapping')
    const app: AppMapping = {}
    for (const [name, id] of Object.entries(mapping)) {
      const platform = name as PhonePlatform
      if (!phonePlatforms.includes(platform) || typeof id !== 'string' || id.length > 255 ||
          !identifier[platform].test(id)) invalid('Invalid platform or application identifier')
      app[platform] = id
    }
    apps[key] = app
  }
  return { apps }
}

export function mappedApp(project: WorkflowProject | undefined, key: string, platform: PhonePlatform) {
  if (project && Object.hasOwn(project.apps, key)) return project.apps[key][platform]
}

export function missingMappings(script: Workflow, platform: PhonePlatform) {
  return [...new Set(script.steps.flatMap(step =>
    'app' in step && appliesTo(step, platform) && !mappedApp(script.project, step.app, platform) ? [step.app] : [],
  ))]
}
