// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import escape from '@scrcpy-plus/utilities/escape'
import { getLocale, t } from '../../common/util'
import { anchorFor, sameRect } from '../../common/automation/checkpointAnchors'
import { approvalLimit, baselineMatch, validApprovalReason } from '../../common/automation/checkpointBaseline'
import type { WorkflowCheckpoint, WorkflowResponse } from '../../common/automation/desktopWorkflow'
import { invalid, isRecord } from '../../common/automation/protocol'
import { validTolerance, validVisualRecord, visualHistoryLimit, type VisualRecord } from '../../common/automation/visualHistory'
import { visualLabels, visualMap } from '../../common/automation/visualLabels'
import type { CheckpointBaselines } from './checkpointBaselines'
import type { SaveReport } from './workflowExport'
import { VisualHistory } from './visualHistory'

function fields(value: Record<string, unknown>, ...names: string[]) {
  if (Object.keys(value).some(key => key !== 'command' && !names.includes(key))) invalid()
}

function documentFor(records: VisualRecord[], choices: unknown) {
  if (!Array.isArray(choices) || !choices.length || choices.length > visualHistoryLimit ||
    Object.keys(choices).length !== choices.length) invalid()
  const seen = new Set<string>()
  const content = choices.map(choice => {
    if (!isRecord(choice) || Object.keys(choice).length !== 3 ||
      typeof choice.id !== 'string' || seen.has(choice.id) ||
      typeof choice.map !== 'boolean' || typeof choice.note !== 'boolean') invalid()
    const row = records.find(item => item.id === choice.id)
    if (!row || (choice.map && !row.cells)) invalid()
    seen.add(row.id)
    const { identity, conditions, colors, result, global, local } = visualLabels(row, choice.note, choice.map)
    const raw = global.raw ? '<p>' + escape(global.raw) + '</p>' : ''
    const details = local.length ? '<p>' + escape(t('visualGlobal')) + ' · ' + escape(global.text) + '</p>' +
      local.map(item => '<p>' + escape(item.text) + '</p>').join('') : ''
    const map = visualMap(row)
    const note = choice.note ? '<p>' + escape(t('baselineNote')) + ' · ' + escape(row.note) + '</p>' : ''
    const image = choice.map ? '<figure><svg role="img" viewBox="' + map.viewBox +
      '" preserveAspectRatio="none" style="aspect-ratio:' + row.width + '/' + row.height + '">' +
      '<path fill="#db2450" d="' + map.path + '"/></svg><figcaption>' + escape(t('visualLegend')) +
      '</figcaption></figure>' : ''
    return '<section><h2>' + escape(t('visualVersion')) + ' · ' + escape(row.version) + '</h2>' +
      '<p>' + escape(identity) + '</p><p>' + escape(conditions) + '</p><p>' + escape(colors) + '</p>' + raw +
      '<strong>' + escape(result) +
      '</strong>' + details + note + image + '</section>'
  }).join('')
  const title = escape(t('visualReport'))
  return `<!doctype html><html lang="${escape(getLocale())}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font:1rem/1.5 system-ui,sans-serif;color:#192c40;margin:auto;padding:1rem;max-width:52rem;overflow-wrap:anywhere}
section{border-top:1px solid #bbc8d7;padding:1rem 0;break-inside:avoid}h1,h2,p{margin:0 0 .5rem}h1{font-size:1.4rem}h2{font-size:1.15rem}
figure{margin:1rem 0}svg{display:block;width:auto;height:auto;max-height:24rem;max-width:100%;background:#e1e8f0;border:1px solid #8295aa}figcaption{font-size:.9rem}</style>
</head><body><h1>${title}</h1>${content}</body></html>`
}

export class VisualReports {
  private store: VisualHistory
  private preview?: { html: string; token: string }
  private generation = 0
  private approval?: {
    token: string
    before: VisualRecord
    frame: number
    reason: string
    current: () => (WorkflowCheckpoint & { script: string }) | undefined
  }
  private approvalGeneration = 0
  constructor(directory: string, private baselines: CheckpointBaselines) {
    this.store = new VisualHistory(join(directory, 'visual-history'))
  }

  reset() {
    this.generation++
    this.preview = undefined
    this.discardApproval()
  }

  discardApproval(step?: number) {
    if (step !== undefined && this.approval?.before.index !== step) return
    this.approvalGeneration++
    this.approval = undefined
  }

  async handle(
    value: Record<string, unknown>,
    current: () => (WorkflowCheckpoint & { script: string }) | undefined,
    save?: SaveReport,
  ): Promise<WorkflowResponse> {
    if (value.command === 'visual-approve' || value.command === 'visual-approval-cancel') {
      fields(value, 'token')
      const pending = this.approval
      if (!pending || value.token !== pending.token) invalid()
      this.approval = undefined
      if (value.command === 'visual-approval-cancel') return {}
      const generation = this.approvalGeneration
      const checkpoint = pending.current()
      if (!checkpoint) invalid()
      const active = () => generation === this.approvalGeneration && pending.current() === checkpoint
      return { baseline: await this.baselines.approve(checkpoint, pending.frame, pending.before, pending.reason, active) }
    }
    if (value.command === 'visual-keep' || value.command === 'visual-approval-preview') {
      const approving = value.command === 'visual-approval-preview'
      fields(value, 'id', 'revision', 'runId', 'checkpointIndex', 'frame', 'version', 'threshold', 'changed', 'total', 'local',
        'tolerance', 'rawChanged', ...(approving ? ['reason', 'expected'] : ['cells']))
      if (approving) this.discardApproval()
      const generation = this.approvalGeneration
      const { frame, version, threshold, changed, total, cells, local, tolerance, rawChanged } = value
      const checkpoint = current()
      if (!checkpoint || value.runId !== checkpoint.runId || typeof frame !== 'number' || !Number.isInteger(frame) ||
        typeof version !== 'string' || typeof threshold !== 'string' || typeof changed !== 'number' ||
        typeof total !== 'number' || (cells !== undefined && !Array.isArray(cells)) ||
        (tolerance !== undefined && !validTolerance(tolerance)) ||
        (rawChanged !== undefined && typeof rawChanged !== 'number') ||
        (local !== undefined && !Array.isArray(local))) invalid()
      const saved = await this.baselines.read(value.id)
      if (current() !== checkpoint || value.revision !== saved.revision ||
          baselineMatch(saved.info, checkpoint, frame) !== 'compatible') invalid()
      const { shot, anchors } = checkpoint.frames[frame]
      if (shot.status !== 'captured') invalid()
      const { index, note, platform, width, height, rotation, regions, critical } = saved.info
      critical?.forEach(({ control }, i) => {
        if (!control) return
        const target = anchorFor(anchors, control)
        const position = local?.[i]?.position
        if (typeof target === 'string' || !position || !sameRect(target, position)) invalid()
      })
      const record = { baselineId: saved.id, revision: saved.revision, note, version, script: checkpoint.script,
        index, platform, width, height, rotation, regions: regions ?? [], capturedAt: shot.metadata.capturedAt,
        changed, total, threshold, ...(tolerance && { tolerance }), ...(rawChanged !== undefined && { rawChanged }),
        ...(critical && { critical }), ...(local && { local }), ...(cells && { cells }) }
      if (approving) {
        const before = { ...record, id: randomUUID() }
        if (generation !== this.approvalGeneration || value.expected !== true || value.checkpointIndex !== index ||
            !validApprovalReason(value.reason) || !validVisualRecord(before) ||
            (!changed && !before.local?.some(area => area.changed)) || (saved.approvals?.length ?? 0) >= approvalLimit) invalid()
        // Confirmation accepts only an opaque token. Bind the original step
        // resolver so another device, run or edited baseline cannot be substituted.
        const token = randomUUID()
        this.approval = { token, before: structuredClone(before), frame, reason: value.reason,
          current: () => current() === checkpoint ? checkpoint : undefined }
        return { approvalToken: token }
      }
      await this.store.keep(record)
      return { retained: true }
    }
    if (value.command === 'save-visual-report') {
      fields(value, 'token')
      const preview = this.preview
      if (!save || !preview || value.token !== preview.token) invalid()
      try {
        const saved = await save(preview.html, () => { if (this.preview !== preview) invalid() })
        return { exportStatus: saved ? 'saved' : 'cancelled' }
      } catch { return { exportStatus: 'failed' } }
    }

    if (value.command !== 'visual-list') this.reset()
    const generation = this.generation
    // Check the parent directory before traversing its history subdirectory.
    const headers = await this.baselines.headers()
    if (value.command === 'preview-visual-report') {
      fields(value, 'choices')
      const html = documentFor(await this.store.list(), value.choices)
      if (generation !== this.generation) invalid()
      this.preview = { html, token: randomUUID() }
      return { visualPreview: this.preview }
    }
    if (value.command === 'visual-delete') {
      fields(value, 'id')
      await this.store.delete(value.id)
      this.reset()
    } else {
      if (value.command !== 'visual-list') invalid()
      fields(value)
    }
    const visuals = (await this.store.list()).map(row => ({
      ...row, replaced: !headers.some(item => item.id === row.baselineId && item.revision === row.revision),
    }))
    return { visuals }
  }
}
