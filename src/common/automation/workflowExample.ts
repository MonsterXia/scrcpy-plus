// SPDX-License-Identifier: MIT
import { parseWorkflow, type WorkflowStep } from './workflow'

// The example has no device selection, bindings, or action that sends input.
export function textExample(text: string, wait: boolean) {
  const target = text.trim()
  return parseWorkflow(
    {
      version: 1,
      steps: [
        ...(wait ? [{ action: 'wait', text: target, timeoutMs: 5000 }] : []),
        { action: 'assert_text', text: target },
      ],
    },
    ['view'],
  )
}

export function exampleText(steps: WorkflowStep[]) {
  const last = steps.at(-1)
  if (last?.action !== 'assert_text') return
  if (steps.length === 1) return last.text
  const first = steps[0]
  if (steps.length === 2 && first.action === 'wait' && first.text === last.text) return last.text
}
