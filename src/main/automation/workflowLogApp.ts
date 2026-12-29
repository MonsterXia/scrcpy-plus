// SPDX-License-Identifier: MIT
import type { FailureApp } from '../../common/automation/desktopWorkflow'
import type { WorkflowLogTarget } from '../../common/automation/workflowRetry'
import type { WorkflowReport, WorkflowStep } from '../../common/automation/workflow'
import { mappedApp, mappedControl, type WorkflowProject } from '../../common/automation/workflowProject'

// Follow the actual trace, including original step numbers after platform
// skips. A scripted target is evidence for a candidate, not a crash diagnosis.
export function failureApp(row: WorkflowReport['results'][number], steps: WorkflowStep[],
  platform: WorkflowLogTarget['platform'], project?: WorkflowProject, through = Infinity): FailureApp | undefined {
  for (let i = row.steps.length - 1; i >= 0; i--) {
    const { index } = row.steps[i]
    if (index > through) continue
    const step = steps[index - 1]
    if (step.action === 'home' || step.action === 'back' || step.action === 'key') return
    let name: string | undefined
    if (step.action === 'open_app' || step.action === 'assert_app') {
      name = 'app' in step ? mappedApp(project, step.app, platform) : step.name
    } else if (platform === 'android' && step.action === 'tap') {
      const selector = 'control' in step ? mappedControl(project, step.control, platform) : step
      if (!selector || !('resourceId' in selector)) continue
      name = selector.resourceId.split(':')[0]
    } else continue
    if (name && /^[a-zA-Z]\w*(?:\.\w+)+$/.test(name)) return { name, index }
    return
  }
}

export function matchesProcess(processName: string, application?: FailureApp) {
  if (!application) return false
  const { name } = application
  return processName === name || (processName.startsWith(name + ':') &&
    /^[\w-]+(?:\.[\w-]+)*$/.test(processName.slice(name.length + 1)))
}
