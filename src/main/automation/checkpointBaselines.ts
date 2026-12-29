// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { AutomationFault, invalid, isRecord, MAX_IMAGE_BYTES } from '../../common/automation/protocol'
import { maxSteps, type Workflow } from '../../common/automation/workflow'
import type { WorkflowCheckpoint } from '../../common/automation/desktopWorkflow'
import { anchorFor, sameRect, validAnchors } from '../../common/automation/checkpointAnchors'
import {
  baselineLimit, noteLimit, validRegions, type BaselineEntry, type BaselineImage, type BaselineInfo,
} from '../../common/automation/checkpointBaseline'
import { frameMetadata } from './frames'
import { scriptVersion } from './workflowHistory'

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const digestPattern = /^[0-9a-f]{64}$/
// Up to 100 mapped controls plus the original two sets of 16 regions.
const headerLimit = 24 * 1024

export function checkpointIdentity(script: Workflow, index: number) {
  // Use the same complete, canonical workflow as the history summary.
  return createHash('sha256').update(scriptVersion(script) + ':' + index).digest('hex')
}

function note(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > noteLimit || /[\r\n\0]/.test(value)) invalid()
  return value.trim()
}

function parseInfo(value: unknown): BaselineInfo {
  if (!isRecord(value)) invalid()
  const { platform, index, identity } = value
  if (platform !== 'ios' && platform !== 'android' && platform !== 'harmony') invalid()
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > maxSteps ||
    typeof identity !== 'string' || !digestPattern.test(identity)) invalid()
  const { width, height, rotation, capturedAt } = frameMetadata({ ...value, generation: 1, sequence: 1 })
  const info: BaselineInfo = { identity, index, platform, width, height, rotation, capturedAt, note: note(value.note) }
  if (value.regions !== undefined) {
    if (!validRegions(value.regions, info)) invalid()
    info.regions = value.regions
  }
  if (value.anchors !== undefined) {
    if (!validAnchors(value.anchors, info)) invalid()
    info.anchors = value.anchors
  }
  if (value.critical !== undefined) {
    if (!validRegions(value.critical, info, true)) invalid()
    for (const rule of value.critical) {
      if (!rule.control) continue
      const anchor = anchorFor(info.anchors, rule.control)
      if (typeof anchor === 'string' || !sameRect(anchor, rule)) invalid()
    }
    info.critical = value.critical
  }
  return info
}

function digest(info: BaselineInfo, png: Buffer) {
  if (png.length < 45 || png.length > MAX_IMAGE_BYTES || png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
      png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== info.width ||
      png.readUInt32BE(20) !== info.height || png.toString('ascii', png.length - 8, png.length - 4) !== 'IEND')
    invalid()
  return createHash('sha256').update(JSON.stringify(info)).update(png).digest('hex')
}

// Two entries can have identical content. Also invalidate open editors on
// replacement with the exact same frame. Older v1 files have no write stamp.
function revision(id: string, checksum: string, stamp?: unknown) {
  const hash = createHash('sha256').update(id).update(checksum)
  if (stamp === undefined) return hash.digest('hex')
  if (typeof stamp !== 'string' || !idPattern.test(stamp)) invalid()
  return hash.update(stamp).digest('hex')
}

// A bounded JSON line followed by the original PNG. Replacing one file commits
// the image and its description together. Listing never loads all images.
export class CheckpointBaselines {
  private writing = false
  constructor(private directory: string) {}

  private path(id: unknown) {
    if (typeof id !== 'string' || !idPattern.test(id)) invalid()
    return join(this.directory, id + '.spb')
  }

  private async ids() {
    const stat = await lstat(this.directory).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat) return []
    if (!stat.isDirectory()) invalid()
    return (await readdir(this.directory, { withFileTypes: true }))
      .filter(item => item.isFile() && item.name.endsWith('.spb'))
      .map(item => item.name.slice(0, -4)).filter(id => idPattern.test(id))
  }

  private async load(id: string, image: boolean) {
    const file = await open(this.path(id), 'r')
    try {
      const { size } = await file.stat()
      const header = Buffer.alloc(headerLimit)
      const { bytesRead } = await file.read(header, 0, header.length, 0)
      const end = header.subarray(0, bytesRead).indexOf(10)
      const length = size - end - 1
      if (end <= 0 || length < 45 || length > MAX_IMAGE_BYTES) invalid()
      const record = JSON.parse(header.toString('utf8', 0, end))
      if (record.version !== 1) invalid()
      const info = parseInfo(record.info)
      if (typeof record.digest !== 'string' || !digestPattern.test(record.digest)) invalid()
      if (!image) return { id, info, revision: revision(id, record.digest, record.stamp) }
      const png = Buffer.alloc(length)
      if ((await file.read(png, 0, length, end + 1)).bytesRead !== length ||
          digest(info, png) !== record.digest) invalid()
      return { id, info, png, revision: revision(id, record.digest, record.stamp) }
    } finally {
      await file.close()
    }
  }

  async headers() {
    return Promise.all((await this.ids()).map(async (id): Promise<BaselineEntry & { revision?: string }> => {
      try { return await this.load(id, false) } catch { return { id } }
    }))
  }

  async list(): Promise<BaselineEntry[]> {
    const items = (await this.headers()).map(({ id, info }): BaselineEntry => info ? { id, info } : { id })
    return items.sort((a, b) => (b.info?.capturedAt ?? 0) - (a.info?.capturedAt ?? 0))
  }

  async read(id: unknown): Promise<BaselineImage> {
    if (typeof id !== 'string' || !(await this.ids()).includes(id)) invalid()
    const result = await this.load(id, true)
    if (!result.png || !result.revision) invalid()
    return { id, info: result.info, png: result.png, revision: result.revision }
  }

  private async edit<T>(update: (ids: string[]) => Promise<T>) {
    if (this.writing) throw new AutomationFault('BUSY', 'Updating baselines')
    this.writing = true
    try { return await update(await this.ids()) } finally { this.writing = false }
  }

  delete(id: unknown) {
    return this.edit(async ids => {
      if (typeof id !== 'string' || !ids.includes(id)) invalid()
      await unlink(this.path(id))
    })
  }

  updateRegions(id: unknown, expected: unknown, regions: unknown, critical?: unknown) {
    return this.edit(async ids => {
      if (typeof id !== 'string' || !ids.includes(id) ||
          typeof expected !== 'string' || !digestPattern.test(expected)) invalid()
      const { info, png, revision } = await this.load(id, true)
      if (!png || expected !== revision) invalid()
      if (regions === undefined) invalid()
      // Canonical field order matters for the checksum, regardless of edit order.
      const next = parseInfo({ ...info, regions, critical: critical === undefined ? info.critical : critical })
      if (!next.regions?.length) delete next.regions
      if (!next.critical?.length) delete next.critical
      return this.write(id, next, png)
    })
  }

  save(checkpoint: WorkflowCheckpoint, frame: unknown, label: unknown, replace: unknown) {
    if (typeof frame !== 'number' || !Number.isInteger(frame)) invalid()
    const row = checkpoint.frames[frame]
    if (row?.shot.status !== 'captured') invalid()
    const info = parseInfo({ ...row.shot.metadata, identity: checkpoint.identity, index: checkpoint.index,
      note: label, platform: row.platform, anchors: row.anchors, regions: undefined, critical: undefined })
    const png = Buffer.from(row.shot.png)
    return this.edit(async ids => {
      if (replace !== undefined && (typeof replace !== 'string' || !ids.includes(replace))) invalid()
      if (replace === undefined && ids.length >= baselineLimit) invalid()
      return this.write(replace ?? randomUUID(), info, png)
    })
  }

  private async write(id: string, info: BaselineInfo, png: Buffer): Promise<BaselineImage> {
    const checksum = digest(info, png)
    const stamp = randomUUID()
    const header = JSON.stringify({ version: 1, info, digest: checksum, stamp }) + '\n'
    if (Buffer.byteLength(header) > headerLimit) invalid()
    const path = this.path(id)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const temporary = path + '.' + randomUUID() + '.tmp'
    const file = await open(temporary, 'wx', 0o600)
    try {
      try {
        await file.writeFile(header)
        await file.writeFile(png)
      } finally { await file.close() }
      await rename(temporary, path)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
    return { id, info, png, revision: revision(id, checksum, stamp) }
  }
}
