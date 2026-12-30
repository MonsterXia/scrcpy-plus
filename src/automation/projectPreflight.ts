// SPDX-License-Identifier: MIT
import { appliesTo, iosKeyCodes, type PhonePlatform } from '../common/automation/phone'
import { checkContext, isRecord, type AutomationContext } from '../common/automation/protocol'
import type { WorkflowRun } from '../common/automation/workflow'
import { bindWorkflowTarget } from '../common/automation/workflowRetry'
import { mappedApp, mappedControl, workflowRequirements, type ProjectIssue } from '../common/automation/workflowProject'
import { resolveLink } from '../common/automation/workflowLink'
import { malformed, type PhoneRequest, type WorkflowTarget } from './phoneSession'

function supported({ script, image }: WorkflowRun, platform: PhonePlatform, capabilities: unknown) {
  const steps = script.steps.filter(step => appliesTo(step, platform))
  if (!steps.length) return true
  if (!isRecord(capabilities)) return false
  const operations = new Set(['sessions.start'])
  if (image) operations.add('screen.capture')
  for (const step of steps) {
    if (step.action === 'open_link') operations.add('apps.link-check').add('apps.link')
    if (step.action === 'open_app') {
      operations.add('apps.list').add('apps.start').add('screen.capture')
      if (platform !== 'ios') operations.add('apps.info')
    }
    if (step.action === 'assert_app') operations.add('apps.top')
    if (step.action === 'wait' || step.action === 'wait_gone' ||
        step.action === 'assert_text' || step.action === 'assert_not_text')
      operations.add('layout.dump')
    if (step.action === 'observe' || step.action === 'wait' || step.action === 'wait_clickable')
      operations.add('screen.capture')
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
  const links = run.script.steps.filter(step => step.action === 'open_link')
  for (const device of run.devices) {
    const matches = inventory.devices.filter(item => isRecord(item) && item.key === device)
    const item = matches[0]
    const platform = item?.platform as PhonePlatform
    const binding = bindWorkflowTarget(inventory.devices, device)
    if (!binding || matches.length !== 1 || !platforms.includes(platform) || item.state !== 'ready' ||
        item.transport === 'receiver' || (platform === 'ios' && item.transport !== 'usb')) {
      issues.push({ device, reason: 'unsupported' })
      continue
    }
    const required = workflowRequirements(run.script, device, platform, run.requireAssertions)
    if (!supported(run, platform, item.capabilities)) {
      // Coverage is known even if another step is unsupported. Keep the
      // existing project diagnostic and identify unchecked devices in JUnit.
      issues.push({ device, reason: 'unsupported' }, ...required.filter(issue => issue.reason === 'missing-assertion'))
      continue
    }
    issues.push(...required)
    const target: WorkflowTarget = { platform, binding }
    targets.set(device, target)
    if (!links.length || required.length) continue
    const step = links.find(step => appliesTo(step, platform))
    const bundle = step && mappedApp(run.script.project, step.app, platform)
    const generation = platform === 'android' ? item.androidAttachment : item.connectionGeneration
    if (!step || !bundle || !Number.isSafeInteger(generation) || generation <= 0 || item.ambiguousIdentity) {
      issues.push({ device, reason: 'unsupported' })
      continue
    }
    // Validate the fully encoded size before taking any lease. Never send
    // the address or its variables in a read-only capability probe.
    resolveLink(step.url, run.variablesByDevice?.get(device) ?? run.variables)
    const status = await request('apps.link-check', { device, platform, bundle, web: /^https?:/i.test(step.url) }, context)
      .catch(() => undefined)
    checkContext(context)
    if (!isRecord(status) || status.available !== true || status.connectionGeneration !== generation ||
        (platform === 'android' ? typeof status.androidUserId !== 'string' || !/^\d{1,10}$/.test(status.androidUserId)
          : status.androidUserId !== undefined)) {
      issues.push({ device, reason: 'unsupported' })
      continue
    }
    target.link = { connectionGeneration: generation, ...(platform === 'android' && { androidUserId: status.androidUserId as string }) }
  }
  return { targets, issues }
}
