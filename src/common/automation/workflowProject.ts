// SPDX-License-Identifier: MIT
import { invalid, isRecord } from './protocol'
import { appliesTo, phonePlatforms, type PhonePlatform } from './phone'
import type { Workflow } from './workflow'
import { hasApplicableChecks } from './workflowVerdict'

export type AppMapping = Partial<Record<PhonePlatform, string>>
export type ControlText = { label: string; role?: string } | { role: string; label?: string }
export type ControlSelector = ControlText | { resourceId: string }
export type ControlMapping = Partial<Record<PhonePlatform, ControlSelector>>
export interface WorkflowProject {
  apps: Record<string, AppMapping>
  controls?: Record<string, ControlMapping>
}
export interface ProjectIssue {
  device: string
  reason: 'missing-app' | 'missing-assertion' | 'unsupported'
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
const maxControls = 100
export const androidId = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+:id\/[A-Za-z_][A-Za-z0-9_.]*$/
const selectorText = { type: 'string', minLength: 1, maxLength: 120 }
const byText = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: { label: selectorText, role: selectorText },
}
const byId = {
  type: 'object',
  additionalProperties: false,
  required: ['resourceId'],
  properties: { resourceId: { type: 'string', pattern: androidId.source, maxLength: 255 } },
}
export const projectSchema = {
  type: 'object',
  required: ['apps'],
  additionalProperties: false,
  properties: {
    controls: {
      type: 'object',
      propertyNames: projectKey,
      maxProperties: maxControls,
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: { android: { oneOf: [byText, byId] }, harmony: byText, ios: byText },
      },
    },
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

function parseSelector(platform: PhonePlatform, value: unknown): ControlSelector {
  if (!isRecord(value) || !Object.keys(value).length) invalid('Expected a control selector')
  if (Object.hasOwn(value, 'resourceId')) {
    const { resourceId } = value
    if (platform !== 'android' || Object.keys(value).length !== 1 || typeof resourceId !== 'string' ||
        resourceId.length > 255 || !androidId.test(resourceId)) invalid('Invalid Android control selector')
    return { resourceId }
  }
  for (const [key, field] of Object.entries(value)) {
    if ((key !== 'label' && key !== 'role') || typeof field !== 'string' || !field.trim() ||
        field.includes('\0') || field.length > selectorText.maxLength) invalid('Invalid control text or role')
  }
  return { ...value } as ControlText
}

function parseControls(value: unknown) {
  if (!isRecord(value) || Object.keys(value).length > maxControls) invalid('Expected up to 100 control mappings')
  const controls: Record<string, ControlMapping> = {}
  for (const [key, mapping] of Object.entries(value)) {
    checkProjectKey(key)
    if (!isRecord(mapping) || !Object.keys(mapping).length) invalid('Expected a control mapping')
    const control: ControlMapping = {}
    for (const [name, selector] of Object.entries(mapping)) {
      const platform = name as PhonePlatform
      if (!phonePlatforms.includes(platform)) invalid('Invalid control platform')
      control[platform] = parseSelector(platform, selector)
    }
    controls[key] = control
  }
  return controls
}

export function mappedControl(project: WorkflowProject | undefined, key: string, platform: PhonePlatform) {
  const controls = project?.controls
  if (controls && Object.hasOwn(controls, key)) return controls[key][platform]
}

export function parseProject(value: unknown): WorkflowProject {
  if (!isRecord(value) || Object.keys(value).some(k => k !== 'apps' && k !== 'controls') ||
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
  return Object.hasOwn(value, 'controls') ? { apps, controls: parseControls(value.controls) } : { apps }
}

export function mappedApp(project: WorkflowProject | undefined, key: string, platform: PhonePlatform) {
  if (project && Object.hasOwn(project.apps, key)) return project.apps[key][platform]
}

export function missingMappings(script: Workflow, platform: PhonePlatform) {
  return [...new Set(script.steps.flatMap(step =>
    'app' in step && appliesTo(step, platform) && !mappedApp(script.project, step.app, platform) ? [step.app] : [],
  ))]
}

// Both the editor's preview and the service snapshot check the same selection.
export function workflowRequirements(
  script: Workflow, device: string, platform: PhonePlatform, requireAssertions = false,
): ProjectIssue[] {
  const issues: ProjectIssue[] = missingMappings(script, platform).map(key => ({ device, key, reason: 'missing-app' }))
  if (requireAssertions && !hasApplicableChecks({ platform }, script.steps))
    issues.push({ device, reason: 'missing-assertion' })
  return issues
}
