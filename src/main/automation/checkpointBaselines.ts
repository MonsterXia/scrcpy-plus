// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { AutomationFault, invalid, isRecord, MAX_IMAGE_BYTES } from '../../common/automation/protocol'
import { maxSteps, type Workflow } from '../../common/automation/workflow'
import type { WorkflowCheckpoint } from '../../common/automation/desktopWorkflow'
import { anchorFor, sameRect, validAnchors } from '../../common/automation/checkpointAnchors'
import { validVisualRecord, type VisualRecord } from '../../common/automation/visualHistory'
import {
  approvalLimit, baselineLimit, baselineMatch, noteLimit, validApprovalReason, validRegions,
  type BaselineApproval, type BaselineEntry, type BaselineImage, type BaselineInfo,
} from '../../common/automation/checkpointBaseline'
import { frameMetadata } from './frames'
import { scriptVersion } from './workflowHistory'

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const digestPattern = /^[0-9a-f]{64}$/
// Keep the v1 header and allow bounded approval summaries, never a second image.
const headerLimit = (24 + approvalLimit * 16) * 1024
const writing = new Set<string>()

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

function validApprovals(value: unknown, id: string): value is BaselineApproval[] {
  return Array.isArray(value) && value.length > 0 && value.length <= approvalLimit &&
    value.every(item => isRecord(item) && Object.keys(item).length === 4 &&
      typeof item.revision === 'string' && digestPattern.test(item.revision) &&
      typeof item.approvedAt === 'number' && Number.isSafeInteger(item.approvedAt) &&
      item.approvedAt >= 0 && item.approvedAt <= 8640000000000000 &&
      validApprovalReason(item.reason) && validVisualRecord(item.before) &&
      item.before.baselineId === id && !Object.hasOwn(item.before, 'cells'))
}

function digest(info: BaselineInfo, png: Buffer, approvals?: BaselineApproval[], current = '') {
  if (png.length < 45 || png.length > MAX_IMAGE_BYTES || png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
      png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== info.width ||
      png.readUInt32BE(20) !== info.height || png.toString('ascii', png.length - 8, png.length - 4) !== 'IEND')
    invalid()
  const hash = createHash('sha256').update(JSON.stringify(info)).update(png)
  // The newest approval can refer to the revision we are computing. Hash
  // that self-reference as an empty slot. Older revisions remain literal.
  if (approvals) hash.update(JSON.stringify(approvals.map((item, index) =>
    index === approvals.length - 1 && item.revision === current ? { ...item, revision: '' } : item)))
  return hash.digest('hex')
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
  private directory: string
  constructor(directory: string) {
    this.directory = resolve(directory)
  }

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

  private async load(id: string, image: boolean): Promise<Omit<BaselineImage, 'png'> & { png?: Buffer }> {
    const file = await open(this.path(id), 'r')
    try {
      const { size } = await file.stat()
      const header = Buffer.alloc(Math.min(size, headerLimit))
      const { bytesRead } = await file.read(header, 0, header.length, 0)
      const end = header.subarray(0, bytesRead).indexOf(10)
      const length = size - end - 1
      if (end <= 0 || length < 45 || length > MAX_IMAGE_BYTES) invalid()
      const record = JSON.parse(header.toString('utf8', 0, end))
      if (record.version !== 1) invalid()
      const info = parseInfo(record.info)
      if (typeof record.digest !== 'string' || !digestPattern.test(record.digest)) invalid()
      const current = revision(id, record.digest, record.stamp)
      if (!image) return { id, info, revision: current }
      const approvals: unknown = record.approvals
      if (approvals !== undefined && !validApprovals(approvals, id)) invalid()
      const png = Buffer.alloc(length)
      if ((await file.read(png, 0, length, end + 1)).bytesRead !== length ||
          digest(info, png, approvals, current) !== record.digest) invalid()
      return { id, info, png, revision: current, ...(approvals && { approvals }) }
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
    return { ...result, png: result.png }
  }

  private async edit<T>(update: (ids: string[]) => Promise<T>) {
    if (writing.has(this.directory)) throw new AutomationFault('BUSY', 'Updating baselines')
    writing.add(this.directory)
    try { return await update(await this.ids()) } finally { writing.delete(this.directory) }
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
      const saved = await this.read(id)
      if (expected !== saved.revision) invalid()
      const { info } = saved
      if (regions === undefined) invalid()
      // Canonical field order matters for the checksum, regardless of edit order.
      const next = parseInfo({ ...info, regions, critical: critical === undefined ? info.critical : critical })
      if (!next.regions?.length) delete next.regions
      if (!next.critical?.length) delete next.critical
      return this.write(id, next, Buffer.from(saved.png), { saved })
    })
  }

  save(
    checkpoint: WorkflowCheckpoint, frame: unknown, label: unknown, replace: unknown,
    expected?: unknown, active?: () => boolean,
  ) {
    if (typeof frame !== 'number' || !Number.isInteger(frame)) invalid()
    const row = checkpoint.frames[frame]
    if (row?.shot.status !== 'captured') invalid()
    const info = parseInfo({ ...row.shot.metadata, identity: checkpoint.identity, index: checkpoint.index,
      note: label, platform: row.platform, anchors: row.anchors, regions: undefined, critical: undefined })
    const png = Buffer.from(row.shot.png)
    return this.edit(async ids => {
      if (active && !active()) invalid()
      if (replace !== undefined && (typeof replace !== 'string' || !ids.includes(replace))) invalid()
      if (replace === undefined) {
        if (expected !== undefined || ids.length >= baselineLimit) invalid()
        return this.write(randomUUID(), info, png, { active })
      }
      const saved = await this.read(replace)
      if (expected !== undefined && (expected !== saved.revision ||
          baselineMatch(saved.info, checkpoint, frame) !== 'compatible')) invalid()
      return this.write(replace, info, png, { saved, active })
    })
  }

  async approve(
    checkpoint: WorkflowCheckpoint & { script: string }, frame: number, before: VisualRecord,
    reason: string, active: () => boolean,
  ): Promise<BaselineImage> {
    if (!active() || !Number.isInteger(frame) || !validApprovalReason(reason) ||
        !validVisualRecord(before) || Object.hasOwn(before, 'cells')) invalid()
    const original = structuredClone(before)
    return this.edit(async () => {
      const saved = await this.read(original.baselineId)
      const { id, info } = saved
      if (!active() || (saved.approvals?.length ?? 0) >= approvalLimit ||
          original.revision !== saved.revision || original.script !== checkpoint.script ||
          baselineMatch(info, checkpoint, frame) !== 'compatible' ||
          original.note !== info.note || original.index !== info.index || original.platform !== info.platform ||
          original.width !== info.width || original.height !== info.height || original.rotation !== info.rotation ||
          !isDeepStrictEqual(original.regions, info.regions ?? []) ||
          !isDeepStrictEqual(original.critical, info.critical)) invalid()
      const { anchors, shot } = checkpoint.frames[frame]
      if (shot.status !== 'captured' || shot.metadata.capturedAt !== original.capturedAt) invalid()
      const critical = info.critical?.map((rule, i) => {
        if (!rule.control) return rule
        const box = anchorFor(anchors, rule.control)
        const position = original.local?.[i]?.position
        if (typeof box === 'string' || !position || !sameRect(position, box)) invalid()
        return { ...rule, ...box }
      })
      const next = parseInfo({ ...info, anchors, critical, note: original.version, capturedAt: original.capturedAt })
      return this.write(id, next, Buffer.from(shot.png), {
        saved, active, approval: { before: original, reason, approvedAt: Date.now(), revision: '' },
      })
    })
  }

  private async write(
    id: string, info: BaselineInfo, png: Buffer,
    { saved, approval, active }: { saved?: BaselineImage; approval?: BaselineApproval; active?: () => boolean },
  ): Promise<BaselineImage> {
    const approvals = approval ? [...(saved?.approvals ?? []), approval] : saved?.approvals
    const checksum = digest(info, png, approvals)
    const stamp = randomUUID()
    const next = revision(id, checksum, stamp)
    if (approval) approval.revision = next
    const header = JSON.stringify({ version: 1, info, digest: checksum, stamp, approvals }) + '\n'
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
      // The reviewed file and run must still be current after staging the
      // complete replacement. No separate history write can partially commit.
      if (saved && (await this.read(id)).revision !== saved.revision) invalid()
      if (active && !active()) invalid()
      await rename(temporary, path)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
    return { id, info, png, revision: next, ...(approvals && { approvals }) }
  }
}
