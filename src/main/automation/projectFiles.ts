// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, mkdir, open, realpath, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import { maxSaved, type SavedWorkflow } from '../../common/automation/desktopWorkflow'
import type { ProjectPreview } from '../../common/automation/projectFiles'
import { AutomationFault, invalid, isRecord, MAX_REQUEST_BYTES } from '../../common/automation/protocol'
import { parseWorkflow } from '../../common/automation/workflow'

type Entry = Pick<SavedWorkflow, 'name' | 'script'> & { file: string }
type Snapshot = Omit<ProjectPreview, 'id'>
const directoryName = 'scrcpy-plus-project'
const maxBytes = 8 * MAX_REQUEST_BYTES

function record(value: unknown, keys: string[]) {
  if (!isRecord(value) || Object.keys(value).some(k => !keys.includes(k))) invalid()
  return value
}

// Only the name determines the path, never the position or the script contents.
// The prefix and fixed-length ASCII suffix are safe even for names like "CON".
function scriptFile(name: string) {
  return 'scripts/flow-' + createHash('sha256').update(name).digest('hex').slice(0, 20) + '.json'
}

function privateLiteral(value: string) {
  const hostPath = /(?:^|[^a-z])[a-z]:[\\/]|\\\\|file:\/|(?:^|[^\w:/]|:(?!\/\/))[\\/](?=\S)/i
  const typedDevice = /(?:^|[^\w.])(?:android|ios|harmony):[^\s/]/i
  return hostPath.test(value) || typedDevice.test(value) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(value)
}

function stable(value: unknown): string {
  const text = JSON.stringify(value, (_key, item) => {
    if (typeof item === 'string') {
      // No host paths or typed device keys in otherwise portable text fields.
      // Arbitrary user-written literals still require human review.
      if (privateLiteral(item)) invalid()
    }
    return isRecord(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item
  }, 2).replace(/[\u202a-\u202e\u2066-\u2069]/g, char => '\\u' + char.charCodeAt(0).toString(16)) + '\n'
  if (Buffer.byteLength(text) > MAX_REQUEST_BYTES) invalid()
  return text
}

function snapshot(entries: Entry[]): Snapshot {
  const manifest = stable({
    version: 1,
    scripts: entries.map(({ name, file, script: { project } }) => ({ name, file, project })),
  })
  const scripts = entries.map(({ name, file, script: { version, steps } }) =>
    ({ name, file, text: stable({ version, steps }) }))
  if (scripts.reduce((total, row) => total + Buffer.byteLength(row.text), Buffer.byteLength(manifest)) > maxBytes)
    invalid()
  return { manifest, scripts }
}

export function selectScripts(library: SavedWorkflow[], folder: unknown, choices: unknown) {
  if (typeof folder !== 'string' || !Array.isArray(choices) || !choices.length || choices.length > maxSaved)
    invalid()
  const files = new Set<string>()
  const entries = Array.from(choices, choice => {
    const { name, mappings } = record(choice, ['name', 'mappings'])
    const item = library.find(s => s.name === name && (s.folder ?? '') === folder)
    if (!item || typeof mappings !== 'boolean') invalid()
    const file = scriptFile(item.name)
    if (files.has(file)) invalid()
    files.add(file)
    const { version, steps, project } = item.script
    const script = parseWorkflow({ version, steps, ...(mappings && project && { project }) })
    return { name: item.name, file, script }
  })
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return snapshot(entries)
}

async function readJson(file: string, budget: { left: number }, canonical = false) {
  const before = await lstat(file)
  const limit = Math.min(MAX_REQUEST_BYTES, budget.left)
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) invalid()
  if (canonical && path.relative(file, await realpath(file)) !== '') invalid()
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1 || info.size > limit || info.dev !== before.dev || info.ino !== before.ino) invalid()
    const bytes = await buffer(handle.createReadStream({ end: limit, autoClose: false }))
    if (bytes.length > limit) invalid()
    budget.left -= bytes.length
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
  } finally {
    await handle.close()
  }
}

export async function readProject(file: string) {
  try {
    if (!/\.json$/i.test(file)) invalid()
    const budget = { left: maxBytes }
    const root = await realpath(path.dirname(file))
    const { version, scripts } = record(await readJson(file, budget), ['version', 'scripts'])
    if (version !== 1 || !Array.isArray(scripts) || !scripts.length || scripts.length > maxSaved) invalid()
    const directory = path.join(root, 'scripts')
    if (!(await lstat(directory)).isDirectory() || path.relative(root, await realpath(directory)) !== 'scripts') invalid()
    const entries: Entry[] = []
    const paths = new Set<string>()
    const names = new Set<string>()
    for (const item of scripts) {
      const { name, file: reference, project } = record(item, ['name', 'file', 'project'])
      if (typeof name !== 'string' || !name || name !== name.trim() || name.length > 64 || /[\r\n\0]/.test(name) ||
          names.has(name) || typeof reference !== 'string' ||
          !/^scripts\/flow-[a-z0-9_-]{1,64}\.json$/.test(reference) || paths.has(reference)) invalid()
      names.add(name)
      paths.add(reference)
      const scriptPath = path.join(root, reference)
      const content = record(await readJson(scriptPath, budget, true), ['version', 'steps'])
      const script = parseWorkflow({ ...content, ...(project !== undefined && { project }) })
      entries.push({ name, file: reference, script })
    }
    return { entries, preview: snapshot(entries) }
  } catch {
    // Avoid exposing a path, script contents or host error in the IPC response.
    invalid()
  }
}

type Created = { file: string; identity: BigIntStats }

async function original({ file, identity }: Created) {
  const now = await lstat(file, { bigint: true })
  return (identity.isDirectory() ? now.isDirectory() : now.isFile() && now.nlink === 1n) &&
    now.dev === identity.dev && now.ino !== 0n && now.ino === identity.ino &&
    now.birthtimeNs === identity.birthtimeNs && path.relative(file, await realpath(file)) === ''
}

// A new directory per export. Publish the index last, so a partial copy cannot
// be imported. Only clean up files created by this attempt.
export async function writeProject(parent: string, data: Snapshot, checkOwner: () => void) {
  const root = path.join(await realpath(parent), directoryName)
  checkOwner()
  try {
    await mkdir(root, { mode: 0o700 })
  } catch (error) {
    if (isRecord(error) && error.code === 'EEXIST') throw new AutomationFault('BUSY', 'Project already exists')
    throw error
  }
  const created: Created[] = []
  const scripts = path.join(root, 'scripts')
  async function directory(file: string) {
    const entry = { file, identity: await lstat(file, { bigint: true }) }
    if (!entry.identity.isDirectory() || !await original(entry)) invalid()
    created.push(entry)
    return entry
  }
  try {
    const base = await directory(root)
    await mkdir(scripts, { mode: 0o700 })
    const nested = await directory(scripts)
    for (const item of [...data.scripts, { file: 'project.json', text: data.manifest }]) {
      if (!await original(base) || !await original(nested)) invalid()
      checkOwner()
      const file = path.join(root, item.file)
      const handle = await open(file, 'wx', 0o600)
      try {
        const entry = { file, identity: await handle.stat({ bigint: true }) }
        created.push(entry)
        if (!await original(entry)) invalid()
        checkOwner()
        await handle.writeFile(item.text)
        await handle.sync()
      } finally {
        await handle.close()
      }
      checkOwner()
    }
    for (const entry of created) if (!await original(entry)) invalid()
    checkOwner()
  } catch (error) {
    // A sync tool may replace an entry while a write is in flight. Leave an
    // unknown entry in place, even if that prevents removal of its parent.
    for (const entry of created.reverse()) {
      if (!await original(entry).catch(() => false)) continue
      const remove = entry.identity.isDirectory() ? rmdir : unlink
      await remove(entry.file).catch(() => {})
    }
    throw error
  }
}
