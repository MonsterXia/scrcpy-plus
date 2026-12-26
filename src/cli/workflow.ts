// SPDX-License-Identifier: MIT
import { createReadStream } from 'node:fs'
import { mcpPlatforms } from '../common/automation/mcp'
import { AutomationFault, invalid, MAX_REQUEST_BYTES, success } from '../common/automation/protocol'
import { parseRun, parseWorkflow, variableNames } from '../common/automation/workflow'
import { PhoneController } from '../mcp/phone'
import { phoneClient } from '../mcp/phoneClient'
import { runWorkflow } from '../mcp/workflowRunner'
import { readText } from './files'

interface Options {
  profilePath: string
  deadline: number
  signal: AbortSignal
  stdin?: AsyncIterable<Uint8Array | string>
}
export interface WorkflowArgs {
  file: string
  devices: string[]
  parallelism?: number
  bindings: boolean
}
export function workflowHelp() {
  return [
    'workflow validate --file <script.json|-> [--json]',
    'workflow run --file <script.json|-> --device <key> [--device <key> ...]',
    '  [--parallelism <1..4>] [--variables-stdin] [--profile <absolute-path>] [--timeout-ms <1..600000>] [--json]',
    'Use a version 1 recording. Validate works offline. Run requires a running desktop service.',
    'Read variables as a JSON object from stdin. Never place sensitive values in command-line arguments.',
    'Exit 0 if all devices pass, 1 for a failed run, 130 for cancellation.',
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
  const variables = args.bindings ? await readJson('-', options) : {}
  const run = parseRun(script, { devices: args.devices, parallelism: args.parallelism, variables })
  const call = phoneClient(options.profilePath)
  const report = await runWorkflow(run, {
    signal: options.signal,
    deadline: options.deadline,
    controller: () => new PhoneController(call, mcpPlatforms, { workflow: true }),
  })
  return { code: options.signal.aborted ? 130 : report.passed ? 0 : 1, result: success(requestId, report) }
}
