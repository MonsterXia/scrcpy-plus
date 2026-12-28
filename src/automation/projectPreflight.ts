// SPDX-License-Identifier: MIT
import { iosKeyCodes, type PhonePlatform } from '../common/automation/phone'
import { checkContext, isRecord, type AutomationContext } from '../common/automation/protocol'
import type { WorkflowRun } from '../common/automation/workflow'
import { bindWorkflowTarget } from '../common/automation/workflowRetry'
import { mappedControl, missingMappings, type ProjectIssue } from '../common/automation/workflowProject'
import { malformed, type PhoneRequest } from './phoneSession'

export interface WorkflowTarget {
  platform: PhonePlatform
  binding: NonNullable<ReturnType<typeof bindWorkflowTarget>>
}

// Recheck discovery for each worker, including queued devices. The global
// preflight and the individual leases do not share a request wrapper.
export function projectRequest(request: PhoneRequest, target?: WorkflowTarget): PhoneRequest {
  if (!target) return request
  return async (operation, params, context) => {
    const result = await request(operation, params, context)
    if (operation === 'devices.list' || operation === 'sessions.wait') {
      const current = operation === 'devices.list' ? result : await request('devices.list', {}, context)
      target.binding.check(isRecord(current) ? current.devices : undefined)
    }
    return result
  }
}

function supported({ script, image }: WorkflowRun, platform: PhonePlatform, capabilities: unknown) {
  if (!isRecord(capabilities)) return false
  const operations = new Set(['sessions.start'])
  if (image) operations.add('screen.capture')
  for (const step of script.steps) {
    if (step.action === 'open_app') {
      operations.add('apps.list').add('apps.start').add('screen.capture')
      if (platform !== 'ios') operations.add('apps.info')
    }
    if (step.action === 'assert_app') operations.add('apps.top')
    if (step.action === 'wait' || step.action === 'assert_text' || step.action === 'assert_not_text')
      operations.add('layout.dump')
    if (step.action === 'observe' || step.action === 'wait') operations.add('screen.capture')
    if (platform === 'ios' && (step.action === 'back' ||
        (step.action === 'key' && !Object.hasOwn(iosKeyCodes, step.key)))) return false
    if ('resourceId' in step) {
      if (platform !== 'android') return false
      operations.add('apps.top').add('layout.dump')
    }
    if ('control' in step) {
      const selector = mappedControl(script.project, step.control, platform)
      operations.add('layout.dump')
      if (selector && 'resourceId' in selector) operations.add('apps.top')
    }
    if (step.action === 'tap' || step.action === 'swipe' || step.action === 'scroll' || step.action === 'type') {
      operations.add('screen.capture').add(step.action === 'type' ? 'input.text' : 'input.' + step.action)
      if ('label' in step) operations.add('layout.dump')
    }
    if (step.action === 'key' || step.action === 'home' || step.action === 'back')
      operations.add('input.key').add('screen.capture')
  }
  return [...operations].every(op => {
    const cap = capabilities[op]
    return isRecord(cap) && cap.supported === true && (cap.available === true || cap.reason === 'session-required')
  })
}

// Resolve all keys against one discovery snapshot before taking the first lease.
// Keep the platform binding for queued workers, never infer it from a key prefix.
export async function preflightProject(
  run: WorkflowRun,
  platforms: readonly PhonePlatform[],
  request: PhoneRequest,
  context: AutomationContext,
) {
  checkContext(context)
  const inventory = await request('devices.list', {}, context)
  checkContext(context)
  if (!isRecord(inventory) || !Array.isArray(inventory.devices)) malformed()
  const targets = new Map<string, WorkflowTarget>()
  const issues: ProjectIssue[] = []
  for (const device of run.devices) {
    const matches = inventory.devices.filter(item => isRecord(item) && item.key === device)
    const item = matches[0]
    const platform = item?.platform as PhonePlatform
    const binding = bindWorkflowTarget(inventory.devices, device)
    if (!binding || matches.length !== 1 || !platforms.includes(platform) || item.state !== 'ready' ||
        item.transport === 'receiver' || (platform === 'ios' && item.transport !== 'usb') ||
        !supported(run, platform, item.capabilities)) {
      issues.push({ device, reason: 'unsupported' })
      continue
    }
    for (const key of missingMappings(run.script, platform))
      issues.push({ device, reason: 'missing-app', key })
    targets.set(device, { platform, binding })
  }
  return { targets, issues }
}
