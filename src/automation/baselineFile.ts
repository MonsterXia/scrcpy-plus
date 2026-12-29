// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { invalid, isRecord, MAX_IMAGE_BYTES } from '../common/automation/protocol'
import { maxSteps, type Workflow } from '../common/automation/workflow'
import { anchorFor, sameRect, validAnchors } from '../common/automation/checkpointAnchors'
import { validVisualRecord } from '../common/automation/visualHistory'
import {
  approvalLimit, noteLimit, validApprovalReason, validRegions,
  type BaselineApproval, type BaselineImage, type BaselineInfo,
} from '../common/automation/checkpointBaseline'

export const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export const digestPattern = /^[0-9a-f]{64}$/
// Keep the v1 header and allow bounded approval summaries, never a second image.
export const headerLimit = (24 + approvalLimit * 16) * 1024

// Hash the validated script, never its bindings, device selection or run options.
// Object property order may differ between an imported file and the editor.
export function scriptVersion(script: Workflow) {
  const canonical = JSON.stringify(script, (_, value) => isRecord(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value)
  return createHash('sha256').update(canonical).digest('hex')
}

export function checkpointIdentity(script: Workflow, index: number) {
  // Use the same complete, canonical workflow as the history summary.
  return createHash('sha256').update(scriptVersion(script) + ':' + index).digest('hex')
}

function note(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > noteLimit || /[\r\n\0]/.test(value)) invalid()
  return value.trim()
}

export function parseInfo(value: unknown): BaselineInfo {
  if (!isRecord(value)) invalid()
  const { platform, index, identity } = value
  if (platform !== 'ios' && platform !== 'android' && platform !== 'harmony') invalid()
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > maxSteps ||
    typeof identity !== 'string' || !digestPattern.test(identity)) invalid()
  const { width, height, rotation, capturedAt, geometryEpoch } = value
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1 || width > 16384 ||
      typeof height !== 'number' || !Number.isInteger(height) || height < 1 || height > 16384 ||
      typeof rotation !== 'number' || ![0, 90, 180, 270].includes(rotation) ||
      typeof capturedAt !== 'number' || !Number.isFinite(capturedAt) || capturedAt < 0 ||
      (geometryEpoch !== undefined && (typeof geometryEpoch !== 'number' || !Number.isSafeInteger(geometryEpoch) ||
        geometryEpoch < 1))) invalid()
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

export function digest(info: BaselineInfo, png: Buffer, approvals?: BaselineApproval[], current = '') {
  if (png.length < 45 || png.length > MAX_IMAGE_BYTES || png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
      png.toString('latin1', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== info.width ||
      png.readUInt32BE(20) !== info.height || png.toString('latin1', png.length - 8, png.length - 4) !== 'IEND')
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
export function revision(id: string, checksum: string, stamp?: unknown) {
  const hash = createHash('sha256').update(id).update(checksum)
  if (stamp === undefined) return hash.digest('hex')
  if (typeof stamp !== 'string' || !idPattern.test(stamp)) invalid()
  return hash.update(stamp).digest('hex')
}

export function baselinePath(directory: string, id: string) {
  if (typeof id !== 'string' || !idPattern.test(id)) invalid()
  return join(directory, id + '.spb')
}

// Header-only reads support the desktop list. Full reads also check the PNG
// and the approval chain before returning any pixels to either client.
export function readBaselineFile(directory: string, id: string, image: true): Promise<BaselineImage>
export function readBaselineFile(directory: string, id: string, image: false): Promise<Omit<BaselineImage, 'png'>>
export async function readBaselineFile(
  directory: string, id: string, image: boolean,
): Promise<BaselineImage | Omit<BaselineImage, 'png'>> {
  const path = baselinePath(directory, id)
  const entry = await lstat(path, { bigint: true })
  if (!entry.isFile() || entry.nlink !== 1n || entry.size > headerLimit + MAX_IMAGE_BYTES) invalid()
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const stat = await file.stat({ bigint: true })
    if (!stat.isFile() || stat.ino !== entry.ino || stat.dev !== entry.dev ||
        stat.size !== entry.size || stat.nlink !== 1n) invalid()
    const size = Number(stat.size)
    const header = Buffer.alloc(Math.min(size, headerLimit))
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    const end = header.subarray(0, bytesRead).indexOf(10)
    const length = size - end - 1
    if (end <= 0 || length < 45 || length > MAX_IMAGE_BYTES) invalid()
    const record: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(header.subarray(0, end)))
    if (!isRecord(record) || record.version !== 1 || !isRecord(record.info) ||
        Object.keys(record).some(key => !['version', 'info', 'digest', 'stamp', 'approvals'].includes(key))) invalid()
    const info = parseInfo(record.info)
    if (Object.keys(record.info).length !== Object.keys(info).length || record.info.note !== info.note ||
        typeof record.digest !== 'string' || !digestPattern.test(record.digest)) invalid()
    const current = revision(id, record.digest, record.stamp)
    if (!image) return { id, info, revision: current }
    const { approvals } = record
    if (approvals !== undefined && !validApprovals(approvals, id)) invalid()
    const png = Buffer.alloc(length)
    if ((await file.read(png, 0, length, end + 1)).bytesRead !== length ||
        digest(info, png, approvals, current) !== record.digest) invalid()
    return { id, info, png, revision: current, ...(approvals && { approvals }) }
  } finally {
    await file.close()
  }
}

// The CLI accepts a profile, never a .spb path or a "latest" fallback.
// Do not enumerate sibling entries or surface filesystem/JSON diagnostics.
export async function readLocalBaseline(profilePath: string, id: string, expected: string): Promise<BaselineImage> {
  try {
    if (!isAbsolute(profilePath) || typeof id !== 'string' || !idPattern.test(id) ||
        typeof expected !== 'string' || !digestPattern.test(expected)) invalid()
    const profile = resolve(profilePath)
    const data = join(profile, 'data')
    const directory = join(data, 'checkpoint-baselines')
    for (const path of [profile, data, directory]) {
      if (!(await lstat(path)).isDirectory()) invalid()
    }
    const saved = await readBaselineFile(directory, id, true)
    if (saved.revision !== expected) invalid()
    return saved
  } catch {
    invalid('Baseline unavailable')
  }
}
