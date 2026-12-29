// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { validCells, validVisualRecord, visualHistoryLimit, type VisualRecord } from '../../common/automation/visualHistory'

const filename = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.spv$/
const headerLimit = 12 * 1024
const fileLimit = 48 * 1024
const writing = new Set<string>()

function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

// A complete first line is enough to recover the summary if the optional
// map is missing. Bind a map's checksum to its original summary.
function encode({ cells, ...record }: VisualRecord) {
  const map = cells ? JSON.stringify(cells) : ''
  const checksum = digest(JSON.stringify(record))
  const header = JSON.stringify({
    format: 1, record, digest: checksum, mapDigest: map ? digest(checksum + map) : undefined,
  })
  const text = header + '\n' + map
  if (Buffer.byteLength(header) > headerLimit || Buffer.byteLength(text) > fileLimit) invalid()
  return text
}

function decode(id: string, data: Buffer): VisualRecord | undefined {
  const newline = data.indexOf(10)
  const end = newline < 0 ? data.length : newline
  if (!end || end > headerLimit) return
  const header = JSON.parse(data.toString('utf8', 0, end))
  const record = header.record
  if (header.format !== 1 || !validVisualRecord(record) || record.id !== id ||
      Object.hasOwn(record, 'cells') || header.digest !== digest(JSON.stringify(record))) return
  const map = data.toString('utf8', end + 1)
  if (!map || digest(header.digest + map) !== header.mapDigest) return record
  try {
    const withMap = { ...record, cells: JSON.parse(map) }
    if (validCells(withMap)) return withMap
  } catch { /* Preserve a valid summary even if the map cannot be decoded. */ }
  return record
}

export class VisualHistory {
  private directory: string

  constructor(directory: string) {
    this.directory = resolve(directory)
  }

  private async ids() {
    const stat = await lstat(this.directory).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat) return []
    if (!stat.isDirectory()) invalid()
    return (await readdir(this.directory, { withFileTypes: true }))
      .filter(item => item.isFile() && filename.test(item.name))
      .map(item => item.name.slice(0, -4))
  }

  private async read(id: string) {
    const file = await open(join(this.directory, id + '.spv'), 'r')
    try {
      const stat = await file.stat()
      if (!stat.isFile()) return
      const data = Buffer.alloc(stat.size > fileLimit ? headerLimit : stat.size)
      const { bytesRead } = await file.read(data, 0, data.length, 0)
      return decode(id, data.subarray(0, bytesRead))
    } finally { await file.close() }
  }

  async list(): Promise<VisualRecord[]> {
    const records: VisualRecord[] = []
    for (const id of await this.ids()) {
      try {
        const record = await this.read(id)
        if (record) records.push(record)
      } catch { /* One damaged or removed entry must not hide the others. */ }
    }
    return records.sort((a, b) => b.capturedAt - a.capturedAt).slice(0, visualHistoryLimit)
  }

  private async edit<T>(update: () => Promise<T>) {
    if (writing.has(this.directory)) throw new AutomationFault('BUSY', 'Updating visual history')
    writing.add(this.directory)
    try { return await update() } finally { writing.delete(this.directory) }
  }

  async keep(input: Omit<VisualRecord, 'id'>): Promise<VisualRecord> {
    if (!isRecord(input) || Object.hasOwn(input, 'id')) invalid()
    const record = { ...input, id: randomUUID() }
    if (!validVisualRecord(record)) invalid()
    const saved = structuredClone(record)
    if (saved.cells === undefined) delete saved.cells
    const data = encode(saved)
    return this.edit(async () => {
      const ids = await this.ids()
      // Damaged headers are not visible in the list, so they must not lock
      // the user out of saving a new result or force any silent eviction.
      if (ids.length >= visualHistoryLimit && (await this.list()).length >= visualHistoryLimit)
        invalid('Visual history is full')
      await mkdir(this.directory, { recursive: true, mode: 0o700 })
      const path = join(this.directory, saved.id + '.spv')
      const temporary = path + '.tmp'
      const file = await open(temporary, 'wx', 0o600)
      try {
        try { await file.writeFile(data) } finally { await file.close() }
        await rename(temporary, path)
      } catch (error) {
        await unlink(temporary).catch(() => {})
        throw error
      }
      return saved
    })
  }

  delete(id: unknown): Promise<void> {
    return this.edit(async () => {
      if (typeof id !== 'string' || !(await this.ids()).includes(id)) invalid()
      await unlink(join(this.directory, id + '.spv'))
    })
  }
}
