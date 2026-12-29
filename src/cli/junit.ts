// SPDX-License-Identifier: MIT
import { access, constants, lstat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DOMImplementation, XMLSerializer } from '@xmldom/xmldom'
import { invalid } from '../common/automation/protocol'
import type { WorkflowReport } from '../common/automation/workflow'
import { isAssertion } from '../common/automation/workflowVerdict'

// Reject common destination mistakes before sending any input to a device.
// The final publish independently enforces no replacement in case of a race.
export async function checkJUnitPath(file: string) {
  if (!file.trim() || file === '-' || /[\\/]$/.test(file)) invalid('Specify --junit <new-file.xml>')
  try {
    await access(dirname(file), constants.W_OK)
  } catch {
    invalid('Specify a writable existing directory for --junit')
  }
  try {
    await lstat(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    invalid('Cannot check the --junit destination')
  }
  invalid('JUnit output already exists. Choose a new path.')
}

function seconds(milliseconds: number) {
  return (Math.max(0, milliseconds) / 1000).toFixed(3)
}

export function workflowJUnit(report: WorkflowReport) {
  const doc = new DOMImplementation().createDocument(null, 'testsuite')
  const suite = doc.documentElement!
  suite.setAttribute('name', 'Scrcpy Plus workflow')
  suite.setAttribute('tests', String(report.results.length))
  suite.setAttribute('time', seconds(report.elapsedMs))
  let failures = 0
  let errors = 0
  let skipped = 0
  for (const [i, result] of report.results.entries()) {
    const test = doc.createElement('testcase')
    test.setAttribute('classname', 'ScrcpyPlus.workflow')
    test.setAttribute('name', `Device ${i + 1}`)
    test.setAttribute('time', seconds(result.elapsedMs))
    suite.appendChild(test)
    // A successful action alone does not verify a platform whose checks were all skipped.
    const unchecked = result.passed && result.platformSkips?.some(isAssertion) && !result.steps.some(isAssertion)
    const omit = !result.cleanupFailed && (result.noApplicableSteps || unchecked)
    if (omit) {
      const excluded = doc.createElement('skipped')
      excluded.setAttribute('message', result.noApplicableSteps ? 'NO_APPLICABLE_STEPS' : 'NO_APPLICABLE_ASSERTIONS')
      test.appendChild(excluded)
      skipped++
    }
    if (result.platformSkips?.length) {
      const info = doc.createElement('system-out')
      info.appendChild(doc.createTextNode(result.platformSkips.map(step =>
        `Step ${step.index} (${step.action}) skipped: ${step.reason}, requires ${step.platform}`,
      ).join('\n')))
      test.appendChild(info)
    }
    if (omit || (result.passed && !result.cleanupFailed)) continue

    // Only include the runner's structured fields. Free text, device keys,
    // arguments and diagnostic attachments may contain private data.
    const step = result.steps.find(entry => !entry.ok)
    const missing = report.preflight?.some(issue => issue.device === result.device && issue.reason === 'missing-assertion')
    const reason = missing ? 'NO_APPLICABLE_ASSERTIONS' : report.preflight?.length ? 'PREFLIGHT_FAILED' :
      step ? step.code ?? 'INTERNAL' : result.cleanupFailed ? 'CLEANUP_FAILED' : 'INTERNAL'
    const assertion = reason === 'ASSERTION_FAILED'
    if (assertion) failures++
    else errors++
    const problem = doc.createElement(assertion ? 'failure' : 'error')
    let message = step ? `Step ${step.index} (${step.action}) ${reason}` : reason
    if (step?.waitReason) message += ` (${step.waitReason})`
    if (step?.outcome) message += ` (outcome ${step.outcome})`
    if (step && result.cleanupFailed) message += ' & CLEANUP_FAILED'
    problem.setAttribute('type', reason)
    problem.setAttribute('message', message)
    problem.appendChild(doc.createTextNode(message))
    test.insertBefore(problem, test.firstChild)
  }
  suite.setAttribute('failures', String(failures))
  suite.setAttribute('errors', String(errors))
  suite.setAttribute('skipped', String(skipped))
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(doc) + '\n'
}
