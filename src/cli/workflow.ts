// SPDX-License-Identifier: MIT
import { createReadStream } from 'node:fs'
import { AutomationFault, invalid, MAX_REQUEST_BYTES, success } from '../common/automation/protocol'
import { parseRun, parseWorkflow, variableNames } from '../common/automation/workflow'
import { phoneClient } from '../automation/phoneClient'
import { runWorkflow } from '../automation/workflowRunner'
import { readText, writeOutput } from './files'
import { checkJUnitPath, workflowJUnit } from './junit'
import { runVisualWorkflow, type visualArgs } from './visualWorkflow'

interface Options {
  profilePath: string
  deadline: number
  signal: AbortSignal
  stdin?: AsyncIterable<Uint8Array | string>
  warn: (text: string) => void
}
export interface WorkflowArgs {
  file: string
  devices: string[]
  parallelism?: number
  requireAssertions?: boolean
  allowLinks?: boolean
  visual?: ReturnType<typeof visualArgs>
  bindings: boolean
  junit?: string
}
export function workflowHelp() {
  return [
    'workflow validate --file <script.json|-> [--json]',
    'workflow run --file <script.json|-> --device <key> [--device <key> ...]',
    '  [--parallelism <1..4>] [--variables-stdin] [--profile <absolute-path>] [--timeout-ms <1..600000>]',
    '  [--require-assertions] [--allow-links] [--junit <new-file.xml>] [--json]',
    '  [--visual-checkpoint <step> --visual-baseline <uuid> --visual-revision <sha256>',
    '    [--visual-limit <percent>] [--visual-tolerance <r,g,b>] [--require-visual]]',
    'Copy visual arguments from Checkpoint baselines in the same profile. Steps start at 1.',
    'Defaults: 0.1% global limit, exact RGB and alpha. Baseline regions always apply.',
    'Visual results are advisory unless --require-visual makes a failed or unavailable check exit 1.',
    'With --require-assertions, every selected device needs an applicable text or foreground app assertion.',
    'A missing assertion blocks the whole batch before the first step and exits 1.',
    'JUnit writes one anonymized test case per device to a new file in an existing directory.',
    'With visual checks, JSON and JUnit separate anonymous operations, assertions and visual results.',
    'Use a version 1 recording. Validate works offline. Run requires a running desktop service.',
    'Preview targets with devices list --json. Choose devices[].key or local Android workflowEmulators[].key.',
    'Pass each full key with --device. After an emulator disconnects, list again and explicitly reselect it.',
    'Runs with emulators label each result source as emulator or device.',
    'Use app keys in open_app and assert_app with project.apps mappings for android, harmony and ios.',
    'open_link requires --allow-links. Review the app, route and marker for every platform before granting access.',
    'Use only authorized test data. Query values must be variable references, e.g. ?item={item}.',
    'Inspect step.link.receipt and step.link.state separately. Never automatically repeat an unknown launch.',
    'Tap by exact label, screen fractions or full Android resourceId (com.example.app:id/confirm).',
    'For platform-specific taps, use a control alias with project.controls. Each selector must be unique.',
    'wait_clickable checks a control alias without tapping. timeoutMs is 1..60000 (default 15000).',
    'wait_gone waits for text or a control alias to disappear from a complete, nonempty hierarchy.',
    'Use either text or control, plus optional timeoutMs (1..60000, default 15000).',
    'Set platform on a step to android, harmony or ios. Omit it for all. No applicable steps exit 1.',
    'Read variables as a JSON object from stdin. Never place sensitive values in command-line arguments.',
    'Exit 0 if all devices pass, 1 for a failed run or report write, 2 for invalid arguments, 130 for cancellation.',
    '',
  ].join('\n')
}
async function readJson(file: string, options: Options) {
  const source = file === '-' ? options.stdin : createReadStream(file)
  if (!source) invalid('stdin is unavailable')
  try {
    return JSON.parse(await readText(source, options, MAX_REQUEST_BYTES))
  } catch (error) {
    if (error instanceof AutomationFault) throw error
    invalid('Cannot read workflow JSON')
  } finally {
    if ('destroy' in source && typeof source.destroy === 'function') source.destroy()
  }
}
export async function workflowCommand(
  requestId: string,
  validate: boolean,
  args: WorkflowArgs,
  options: Options,
) {
  if (!args.file) invalid('Specify --file <script.json|->')
  if (!validate && args.file === '-' && args.bindings)
    invalid('stdin cannot supply both script and variables')
  const script = parseWorkflow(await readJson(args.file, options))
  const names = variableNames(script.steps)
  if (validate) {
    return {
      code: 0,
      result: success(requestId, { version: script.version, steps: script.steps.length, variables: names }),
    }
  }
  if (script.steps.some(step => step.action === 'open_link')) {
    if (!args.allowLinks) invalid('Review the target links and pass --allow-links to authorize this launch')
    if (args.visual) invalid('App link runs do not capture images')
  }
  const variables = args.bindings ? await readJson('-', options) : {}
  const run = parseRun(script, {
    devices: args.devices, parallelism: args.parallelism, requireAssertions: args.requireAssertions, variables,
  })
  if (args.junit !== undefined) await checkJUnitPath(args.junit)
  const call = phoneClient(options.profilePath)
  const report = args.visual ? await runVisualWorkflow(run, args.visual, call, options) : await runWorkflow(run, {
    signal: options.signal,
    deadline: options.deadline,
    requestFor: () => call,
  })
  let code = report.passed ? 0 : 1
  if (args.junit !== undefined) {
    try {
      await writeOutput(Buffer.from(workflowJUnit(report)), {}, args.junit, false)
    } catch {
      // The workflow already ran. Preserve its result even if publication failed.
      options.warn('Could not save JUnit XML. Check the workflow result before repeating any actions.\n')
      code = 1
    }
  }
  return { code: options.signal.aborted ? 130 : code, result: success(requestId, report) }
}
