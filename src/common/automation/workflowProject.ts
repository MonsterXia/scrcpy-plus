// SPDX-License-Identifier: MIT
import { invalid, isRecord } from './protocol'
import descriptions from './descriptions.json'
import { appliesTo, phonePlatforms, type PhonePlatform } from './phone'
import type { Workflow } from './workflow'
import { hasApplicableChecks } from './workflowVerdict'

export type AppMapping = Partial<Record<PhonePlatform, string>>
export type ControlText = { label: string; role?: string } | { role: string; label?: string }
export type ControlSelector = ControlText | { resourceId: string }
export type ControlMapping = Partial<Record<PhonePlatform, ControlSelector>>
export interface EntryRule {
  platforms: PhonePlatform[]
  exceptions?: PhonePlatform[]
}
export interface EntryPage {
  app: string
  anchor: string
  controls: Record<string, EntryRule>
}
export interface WorkflowProject {
  apps: Record<string, AppMapping>
  controls?: Record<string, ControlMapping>
  entries?: Record<string, EntryPage>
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
export const maxEntryPages = 30
export const maxPageEntries = 30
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
const platformList = {
  type: 'array', minItems: 1, maxItems: phonePlatforms.length, uniqueItems: true,
  items: { type: 'string', enum: phonePlatforms },
}
const entryRule = {
  type: 'object',
  additionalProperties: false,
  required: ['platforms'],
  properties: { platforms: platformList, exceptions: platformList },
  allOf: phonePlatforms.map(platform => {
    const includes = { type: 'array', contains: { const: platform } }
    return {
      if: { required: ['exceptions'], properties: { exceptions: includes } },
      then: { properties: { platforms: includes } },
    }
  }),
}
const pageFields = ['app', 'anchor', 'controls']
export const projectSchema = {
  type: 'object',
  required: ['apps'],
  additionalProperties: false,
  if: { required: ['entries'] },
  then: {
    required: ['controls'],
    properties: { apps: { type: 'object', minProperties: 1 }, controls: { type: 'object', minProperties: 2 } },
  },
  properties: {
    entries: {
      type: 'object', propertyNames: projectKey, minProperties: 1, maxProperties: maxEntryPages,
      additionalProperties: {
        type: 'object',
        description: descriptions.workflowEntryPage,
        additionalProperties: false,
        required: pageFields,
        properties: {
          app: projectKey,
          anchor: projectKey,
          controls: {
            type: 'object', propertyNames: projectKey, minProperties: 1, maxProperties: maxPageEntries,
            additionalProperties: entryRule,
          },
        },
      },
    },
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

export function checkProjectKey(value: unknown): asserts value is string {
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

function entryPlatforms(value: unknown, allowed: readonly PhonePlatform[] = phonePlatforms): PhonePlatform[] {
  if (!Array.isArray(value) || !value.length || value.length > allowed.length) invalid('Invalid entry platforms')
  const result: PhonePlatform[] = []
  for (const platform of value) {
    if (!allowed.includes(platform) || result.includes(platform)) invalid('Invalid entry platforms')
    result.push(platform)
  }
  return result
}

// Check references within the project. Comparison handles missing per-platform selectors.
function parseEntries(value: unknown, { apps, controls }: WorkflowProject) {
  if (!controls || !isRecord(value) || !Object.keys(value).length || Object.keys(value).length > maxEntryPages)
    invalid('Invalid entry pages')
  const entries: Record<string, EntryPage> = {}
  for (const [key, page] of Object.entries(value)) {
    checkProjectKey(key)
    if (!isRecord(page) || Object.keys(page).length !== pageFields.length ||
        !pageFields.every(field => Object.hasOwn(page, field))) invalid('Invalid entry page')
    const { app, anchor } = page
    checkProjectKey(app)
    checkProjectKey(anchor)
    if (!Object.hasOwn(apps, app) || !Object.hasOwn(controls, anchor) || !isRecord(page.controls) ||
        !Object.keys(page.controls).length || Object.keys(page.controls).length > maxPageEntries)
      invalid('Invalid entry page references')
    const rules: Record<string, EntryRule> = {}
    for (const [control, rule] of Object.entries(page.controls)) {
      checkProjectKey(control)
      if (control === anchor || !Object.hasOwn(controls, control) || !isRecord(rule) ||
          !Object.hasOwn(rule, 'platforms') || Object.keys(rule).some(k => k !== 'platforms' && k !== 'exceptions'))
        invalid('Invalid entry control')
      const platforms = entryPlatforms(rule.platforms)
      rules[control] = Object.hasOwn(rule, 'exceptions')
        ? { platforms, exceptions: entryPlatforms(rule.exceptions, platforms) } : { platforms }
    }
    entries[key] = { app, anchor, controls: rules }
  }
  return entries
}

export function parseProject(value: unknown): WorkflowProject {
  if (!isRecord(value) || Object.keys(value).some(k => k !== 'apps' && k !== 'controls' && k !== 'entries') ||
      !Object.hasOwn(value, 'apps') || !isRecord(value.apps) || Object.keys(value.apps).length > maxApps)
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
  const project: WorkflowProject = { apps }
  if (Object.hasOwn(value, 'controls')) project.controls = parseControls(value.controls)
  if (Object.hasOwn(value, 'entries')) project.entries = parseEntries(value.entries, project)
  return project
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
  const links = script.steps.filter(step => step.action === 'open_link')
  if (links.length && !links.some(step => appliesTo(step, platform))) issues.push({ device, reason: 'unsupported' })
  if (requireAssertions && !hasApplicableChecks({ platform }, script.steps))
    issues.push({ device, reason: 'missing-assertion' })
  return issues
}
