// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { AutomationFault, invalid } from '../../common/automation/protocol'
import type { WorkflowCheckpoint } from '../../common/automation/desktopWorkflow'
import { anchorFor, sameRect } from '../../common/automation/checkpointAnchors'
import { validVisualRecord, type VisualRecord } from '../../common/automation/visualHistory'
import {
  approvalLimit, baselineLimit, baselineMatch, validApprovalReason,
  type BaselineApproval, type BaselineEntry, type BaselineImage, type BaselineInfo,
} from '../../common/automation/checkpointBaseline'
import {
  baselinePath, digest, digestPattern, headerLimit, idPattern, parseInfo, readBaselineFile, revision,
} from '../../automation/baselineFile'
export { checkpointIdentity } from '../../automation/baselineFile'

const writing = new Set<string>()

// A bounded JSON line followed by the original PNG. Replacing one file commits
// the image and its description together. Listing never loads all images.
export class CheckpointBaselines {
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
      .filter(item => item.isFile() && item.name.endsWith('.spb'))
      .map(item => item.name.slice(0, -4)).filter(id => idPattern.test(id))
  }

  async headers() {
    return Promise.all((await this.ids()).map(async (id): Promise<BaselineEntry & { revision?: string }> => {
      try { return await readBaselineFile(this.directory, id, false) } catch { return { id } }
    }))
  }

  async list(): Promise<BaselineEntry[]> {
    const items = (await this.headers()).map(({ id, info }): BaselineEntry => info ? { id, info } : { id })
    return items.sort((a, b) => (b.info?.capturedAt ?? 0) - (a.info?.capturedAt ?? 0))
  }

  async read(id: unknown): Promise<BaselineImage> {
    if (typeof id !== 'string' || !(await this.ids()).includes(id)) invalid()
    return readBaselineFile(this.directory, id, true)
  }

  private async edit<T>(update: (ids: string[]) => Promise<T>) {
    if (writing.has(this.directory)) throw new AutomationFault('BUSY', 'Updating baselines')
    writing.add(this.directory)
    try { return await update(await this.ids()) } finally { writing.delete(this.directory) }
  }

  delete(id: unknown) {
    return this.edit(async ids => {
      if (typeof id !== 'string' || !ids.includes(id)) invalid()
      await unlink(baselinePath(this.directory, id))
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
    const path = baselinePath(this.directory, id)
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
