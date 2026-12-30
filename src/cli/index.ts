import { createReadStream } from 'node:fs'
import { readText, writeScreenshot, writeArtifact } from './files'
import { randomUUID } from 'node:crypto'
import { defaultProfile } from '../automation/profile'
import * as path from 'node:path'
import { AutomationFault, exitCode, failure, isRecord, operations, parseRequest, publicSchema, success } from '../common/automation/protocol'
import type { AutomationResult } from '../common/automation/protocol'
import { callAutomation, resolveClientId } from '../automation/client'
import { formatResult } from './output'
import { startService } from '../automation/start'
import { workflowCommand, workflowHelp } from './workflow'
import { visualArgs, visualFlags } from './visualWorkflow'

export interface CliIo { stdin?: AsyncIterable<Uint8Array | string>; stdout(data: string | Uint8Array): void; stderr(text: string): void; signal: AbortSignal }
const artifactCommands = new Set(['mirrors.capture', 'screen.snapshot', 'logs.capture', 'layout.dump', 'webviews.dom'])
const outputCommands = new Set(['screen.capture', ...artifactCommands])
function help(operation?: string) {
  if (operation === 'workflow.run' || operation === 'workflow.validate') return workflowHelp()
  if (operation && operations[operation]) {
    const definition=operations[operation]
    const lines=Object.entries(definition.parameters).map(([name,rule])=>{
      const flag='--'+name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
      return `  ${flag}${rule.type==='boolean'?'':` <${rule.type}>`} ${definition.required.includes(name)?'(required)':''}${rule.enum?` [${rule.enum.join('|')}]`:''}${rule.minimum!==undefined?` min=${rule.minimum}`:''}${rule.maximum!==undefined?` max=${rule.maximum}`:''}`
    })
    if (outputCommands.has(operation)) lines.push('  --output <path> (required); --overwrite to replace an existing file')
    if (operation === 'devices.list') lines.push('  Local Android emulators appear in workflowEmulators. Use their current keys only with workflow run --device.')
    if (operation === 'mirrors.capture') lines.push('  --output - streams the PNG to stdout')
    if (operation==='input.text') lines.push('  --text-file <path> or --text-stdin replaces --text; use --text=VALUE for leading dashes')
    if (operation==='shell.run') lines.push('  --command-file <path> or --command-stdin replaces --command')
    return `${operation.replace('.',' ')}: ${definition.description}\n${lines.join('\n')}\nOptions: --json --profile <absolute-path> --client <name> --timeout-ms <1..600000>\n`
  }
  return `Scrcpy Plus automation (protocol v1)\n\nCommands:\n  workflow validate --file <script.json|->\n  workflow run --file <script.json> --device <key> [--device <key> ...]\n  service start --app <absolute-executable> [--app-arg <argument>]\n  ${Object.keys(operations).map(name => name.replace('.', ' ')).join('\n  ')}\n\nOptions: --json --profile <absolute-path> --client <name> --timeout-ms <1..600000>\nDevice capabilities requires --device <key>. service start defaults to 60000 ms.\nOther commands require a running app; --help, schema and workflow validate work offline.\n`
}
function parseArgs(argv: string[]) {
  const flags: Record<string, string | boolean> = Object.create(null), appArgs: string[] = [], words: string[] = []
  const devices: string[] = []
  const booleans = new Set(['require-visual','require-assertions','allow-links','variables-stdin','json','help','overwrite','text-stdin','command-stdin', ...Object.values(operations).flatMap(op => Object.entries(op.parameters).filter(([,rule]) => rule.type === 'boolean').map(([key]) => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())))])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) { words.push(arg); continue }
    const separator = arg.indexOf('=')
    const key = separator < 0 ? arg.slice(2) : arg.slice(2, separator)
    if (Object.hasOwn(flags, key) && key !== 'app-arg' && key !== 'device') throw new AutomationFault('INVALID_ARGUMENT', `Duplicate option: --${key}`)
    if (booleans.has(key)) {
      if (separator >= 0) throw new AutomationFault('INVALID_ARGUMENT', `Unexpected value: --${key}`)
      flags[key] = true
    } else {
      const value = separator < 0 ? argv[++i] : arg.slice(separator + 1)
      if (value === undefined || (separator < 0 && key !== 'app-arg' && value.startsWith('--'))) throw new AutomationFault('INVALID_ARGUMENT', `Missing value: --${key}`)
      if (key === 'device') devices.push(value)
      if (key === 'app-arg') appArgs.push(value); else flags[key] = value
    }
  }
  if (flags.help && words.length === 0) {
    if (Object.keys(flags).some(key => key !== 'help' && key !== 'json') || appArgs.length) throw new AutomationFault('INVALID_ARGUMENT', 'Unknown help option')
    return { help: true as const }
  }
  const operation = words.join('.')
  const workflow = operation === 'workflow.run' || operation === 'workflow.validate'
  if (devices.length > 1 && operation !== 'workflow.run') throw new AutomationFault('INVALID_ARGUMENT', 'Duplicate option: --device')
  if (!workflow && operation !== 'service.start' && !Object.hasOwn(operations, operation)) throw new AutomationFault('INVALID_ARGUMENT', 'Unknown command; use --help')
  const schema = operations[operation]
  const allowed = new Set(['json','help','profile','client','timeout-ms', ...Object.keys(schema?.parameters || {}).map(key => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()))])
  if (workflow) {
    allowed.delete('client')
    allowed.add('file')
    if (operation === 'workflow.run') {
      allowed.add('device')
      allowed.add('parallelism')
      allowed.add('variables-stdin')
      allowed.add('junit')
      allowed.add('require-assertions')
      allowed.add('allow-links')
      for (const key of visualFlags) allowed.add(key)
    }
  }
  if (operation === 'service.start') { allowed.add('app'); allowed.add('app-arg') }
  if (outputCommands.has(operation)) { allowed.add('output'); allowed.add('overwrite') }
  if (operation === 'input.text') { allowed.add('text-file'); allowed.add('text-stdin') }
  if (operation === 'shell.run') { allowed.add('command-file'); allowed.add('command-stdin') }
  if (appArgs.length && operation !== 'service.start') throw new AutomationFault('INVALID_ARGUMENT', '--app-arg requires service start')
  for (const key of Object.keys(flags)) if (!allowed.has(key)) throw new AutomationFault('INVALID_ARGUMENT', `Unknown option: --${key}`)
  const params: Record<string, unknown> = {}
  for (const [key, rule] of Object.entries(schema?.parameters || {})) {
    const value = flags[key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())]
    if (value === undefined) continue
    if (rule.type === 'integer' || rule.type === 'number') {
      if (typeof value !== 'string' || !value.trim()) throw new AutomationFault('INVALID_ARGUMENT', `Missing numeric value: ${key}`)
      params[key] = Number(value)
    } else params[key] = rule.type === 'boolean' ? value === true : value
  }
  if (!flags.help && outputCommands.has(operation) && (typeof flags.output !== 'string' || !flags.output)) throw new AutomationFault('INVALID_ARGUMENT', 'This command requires --output <path>')
  if (!flags.help && operation === 'mirrors.capture' && flags.output === '-' && (flags.json || flags.overwrite))
    throw new AutomationFault('INVALID_ARGUMENT', 'PNG stdout cannot be combined with --json or --overwrite')
  if (!flags.help && operation === 'input.text' && ['text','text-file','text-stdin'].filter(key => flags[key] !== undefined).length !== 1) throw new AutomationFault('INVALID_ARGUMENT', 'Choose exactly one of --text, --text-file or --text-stdin')
  if (!flags.help && operation === 'shell.run' && ['command','command-file','command-stdin'].filter(key => flags[key] !== undefined).length !== 1) throw new AutomationFault('INVALID_ARGUMENT', 'Choose exactly one of --command, --command-file or --command-stdin')
  const timeoutMs = flags['timeout-ms'] === undefined ? workflow ? 600000 : operation === 'service.start' ? 60000 : schema?.timeoutMs ?? 30000 : Number(flags['timeout-ms'])
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) throw new AutomationFault('INVALID_ARGUMENT', 'Invalid timeout-ms')
  const profilePath = flags.profile === undefined ? defaultProfile() : String(flags.profile)
  if (!path.isAbsolute(profilePath)) throw new AutomationFault('INVALID_ARGUMENT', 'Profile path must be absolute')
  const batch = workflow ? {
    devices, file: String(flags.file ?? ''), bindings: flags['variables-stdin'] === true,
    junit: typeof flags.junit === 'string' ? flags.junit : undefined,
    requireAssertions: flags['require-assertions'] === true,
    allowLinks: flags['allow-links'] === true,
    visual: visualArgs(flags),
    parallelism: flags.parallelism === undefined ? undefined : Number(flags.parallelism),
  } : undefined
  return { help: Boolean(flags.help), batch, operation, params, timeoutMs, profilePath, client: String(flags.client ?? 'default'), app: typeof flags.app === 'string' ? flags.app : undefined, appArgs, output: flags.output as string | undefined, overwrite: flags.overwrite === true, textFile: flags[operation === 'shell.run' ? 'command-file' : 'text-file'] as string | undefined, textStdin: flags[operation === 'shell.run' ? 'command-stdin' : 'text-stdin'] === true }
}
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  // Passthrough arguments can have exactly the same spelling as a CLI flag.
  let json = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--app-arg') i++
    else if (argv[i] === '--json') json = true
  }
  const requestId = randomUUID()
  let result: AutomationResult
  try {
    const args = parseArgs(argv)
    if (args.help) { io.stdout(help(args.operation)); return 0 }
    const deadline = Date.now() + args.timeoutMs!
    if (args.batch) {
      const { result, code } = await workflowCommand(requestId, args.operation === 'workflow.validate', args.batch,
        { profilePath: args.profilePath!, deadline, signal: io.signal, stdin: io.stdin, warn: text => io.stderr(text) })
      io.stdout(formatResult(result, json))
      return code
    }
    if (['input.text','shell.run'].includes(args.operation!) && (args.textFile !== undefined || args.textStdin)) {
      const stream = args.textFile === undefined ? io.stdin : createReadStream(args.textFile)
      if (!stream) throw new AutomationFault('INVALID_ARGUMENT', 'stdin is unavailable')
      try { args.params![args.operation === 'shell.run' ? 'command' : 'text'] = await readText(stream, { deadline, signal: io.signal }) }
      finally { if ('destroy' in stream && typeof stream.destroy === 'function') stream.destroy() }
    }
    const request = args.operation === 'service.start' ? undefined : parseRequest({ apiVersion: 1, requestId, clientId: 'offline', operation: args.operation, params: args.params, timeoutMs: args.timeoutMs })
    if (args.operation === 'schema') result = success(requestId, publicSchema())
    else {
      const clientId = await resolveClientId(args.profilePath!, args.client!)
      const options = { profilePath: args.profilePath!, deadline, signal: io.signal }
      result = args.operation === 'service.start' ? await startService(args.app, args.appArgs!, clientId, options) : await callAutomation({ ...request!, clientId }, options)
    }
    if (args.operation === 'mirrors.capture' && args.output === '-' && result.ok) {
      const data = result.data
      if (!isRecord(data) || !isRecord(data.artifact) || data.artifact.mimeType !== 'image/png' || !(data.bytes instanceof Uint8Array))
        throw new AutomationFault('INTERNAL', 'Invalid window capture')
      io.stdout(data.bytes)
      return 0
    }
    if (artifactCommands.has(args.operation!) && result.ok) result = success(requestId, await writeArtifact(result.data, args.output!, args.overwrite!))
    if (args.operation === 'screen.capture' && result.ok) result = success(requestId, await writeScreenshot(result.data, args.output!, args.overwrite!))
  } catch (error) { result = failure(requestId, error) }
  const text = formatResult(result, json)
  if (!result.ok && !json) io.stderr(text); else io.stdout(text)
  return exitCode(result)
}
if (require.main === module) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel)
  void runCli(process.argv.slice(2), { stdin: process.stdin, stdout: text => process.stdout.write(text), stderr: text => process.stderr.write(text), signal: controller.signal })
    .then(code => { process.exitCode = code })
    .finally(() => { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel) })
}
