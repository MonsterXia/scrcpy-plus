// SPDX-License-Identifier: MIT
import { runWorkflow } from '../../automation/workflowRunner'
import type { DeviceReport, WorkflowReport, WorkflowRun } from '../../common/automation/workflow'
import type { SmokeEvidence } from '../../common/automation/smoke'
import type { ProjectDeployment } from '../lib/deployment/deployment'
import { AutomationFault, isRecord } from '../../common/automation/protocol'
import { mappedApp, workflowRequirements } from '../../common/automation/workflowProject'

export type SmokePlan = ReturnType<ProjectDeployment['takeSmoke']>

// Check queued phones just before their own project preflight. A missing
// connection or unsupported mapping on one phone must not block its peers.
export async function runSmoke(
  plan: SmokePlan, run: WorkflowRun, retry: boolean, options: Parameters<typeof runWorkflow>[1],
): Promise<WorkflowReport> {
  const start = Date.now()
  const results: DeviceReport[] = []
  const untested = (device: string, smoke: SmokeEvidence): DeviceReport => ({
    device, smoke, platform: smoke.platform, passed: false, steps: [], skipped: run.script.steps.length, elapsedMs: 0,
  })

  // Strict coverage is a batch requirement, even though phones are then
  // checked individually against their immutable deployment connections.
  const preflight = run.devices.flatMap(device => workflowRequirements(run.script, device,
    plan.rows.find(row => row.key === device)!.evidence.platform, run.requireAssertions))
  for (const [index, device] of run.devices.entries()) {
    const { evidence: original, user } = plan.rows.find(row => row.key === device)!
    if (preflight.length) {
      results.push(untested(device, { ...original, reason: 'preflight' }))
      continue
    }
    if (options.signal.aborted || Date.now() >= options.deadline) {
      results.push(untested(device, { ...original, reason: 'cancelled' }))
      continue
    }
    const before = await plan.check(device)
    if (before.reason || options.signal.aborted) {
      results.push(untested(device, { ...before, reason: before.reason ?? 'cancelled' }))
      continue
    }
    let report: WorkflowReport
    let foregroundLost = false
    let lost: SmokeEvidence | undefined
    const identifier = mappedApp(run.script.project, plan.app, before.platform)
    try {
      report = await runWorkflow({ ...run, devices: [device] }, {
        ...options,
        requestFor: key => {
          const request = options.requestFor(key)
          return async (operation, params, context) => {
            // A matching string in another app cannot verify this deployment.
            const checkApp = async () => {
              const top = await request('apps.top', { device }, context).catch(() => undefined)
              if (!isRecord(top) || top.name !== identifier) {
                foregroundLost = true
                throw new AutomationFault('UNAVAILABLE', 'Cannot verify the foreground app')
              }
            }
            if (operation === 'layout.dump' || operation.startsWith('input.')) await checkApp()
            // Explicit names may have been resolved via a matching display
            // label. Only the installed bundle and original user may launch.
            if (operation === 'apps.info' || operation === 'apps.start') {
              if (params.bundle !== identifier) lost = { ...before, reason: 'identity' }
              else if (before.platform === 'android' && String(params.androidUserId) !== user)
                lost = { ...before, reason: 'user' }
              if (lost) throw new AutomationFault('UNAVAILABLE', 'Unexpected launch target')
            }
            if (operation.startsWith('input.') || operation === 'apps.start') {
              const current = await plan.check(device)
              if (current.reason) {
                lost = current
                throw new AutomationFault('UNAVAILABLE', 'Deployment changed before dispatch')
              }
            }
            const result = await request(operation, params, context)
            if (operation === 'layout.dump') await checkApp()
            return result
          }
        },
        progress: (_, completed) => options.progress?.(index, completed),
        onFailure: (_, from, to) => options.onFailure?.(index, from, to),
      })
    } catch {
      results.push(untested(device, { ...before, reason: options.signal.aborted ? 'cancelled' : 'preflight' }))
      continue
    }
    const row = report.results[0]
    row.platform = before.platform
    row.smoke = before
    // Never count an observation if the attachment, user or version changed
    // during the run. Preserve attempted steps, including uncertain writes.
    if (report.preflight?.length) row.smoke.reason = 'preflight'
    else {
      const after = lost ?? await plan.check(device)
      if (after.reason || foregroundLost || row.steps.some(step => step.code === 'NOT_FOUND')) {
        row.passed = false
        row.smoke = { ...after, reason: after.reason ?? (foregroundLost ? 'foreground' : 'connection') }
      }
    }
    results.push(row)
  }
  if (!retry) {
    for (const { key, evidence } of plan.rows) {
      if (!run.devices.includes(key)) results.push(untested(key, { ...evidence, reason: evidence.reason ?? 'excluded' }))
    }
  }
  const succeeded = results.filter(row => row.passed).length
  return { passed: succeeded === results.length, total: results.length, succeeded, results, elapsedMs: Date.now() - start,
    ...(preflight.length && { preflight }) }
}
