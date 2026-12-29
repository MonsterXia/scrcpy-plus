// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { LayoutPage, LayoutCell } from 'common/automation/layoutComparison'
import { phonePlatforms } from 'common/automation/phone'
import { maxDevices, type WorkflowStep } from 'common/automation/workflow'
import { maxEntryPages, type EntryPage, type WorkflowProject } from 'common/automation/workflowProject'
import { platformName } from 'common/automation/workflowLabels'
import { groupConnection } from 'common/automation/workflowRetry'
import { deviceLabels } from './deviceProfiles'
import { layoutReasons } from './LayoutComparison'
import { EntryEditor, requirement } from './EntryEditor'
import Style from './LayoutComparison.module.scss'

interface Props {
  project: WorkflowProject
  steps: WorkflowStep[]
  targets: ITarget[]
  inventory: ITarget[]
  close: () => void
  save: (next: WorkflowProject) => void
}

type Decision = 'pending' | 'ignored' | 'reviewed'
type Snapshot = { pages: LayoutPage[]; marks: Map<string, Decision> }

// A platform exception applies only to a verified absence. A failed or
// ambiguous read cannot establish absence, even for an optional entry.
function entries(page: EntryPage, targets: ITarget[], stale: boolean[], snapshot?: Snapshot) {
  return Object.entries(page.controls).map(([key, rule]) => ({
    key, rule,
    cells: targets.map(({ platform }, i) => {
      const source = snapshot?.pages[i]
      const expected = requirement(rule, platform)
      const cell: LayoutCell = stale[i] ? { status: 'verify', reason: 'changed' }
        : source && Object.hasOwn(source.cells, key) ? source.cells[key]
          : { status: 'verify', reason: 'unavailable' }
      const status = expected === 'skip' ? 'skip' : !snapshot ? 'idle'
        : cell.status === 'missing' && expected === 'optional' ? 'exception' : cell.status
      return { cell, expected, status }
    }),
  }))
}

function summarize(rows: ReturnType<typeof entries>) {
  const counts = { found: 0, missing: 0, exception: 0, verify: 0 }
  for (const { cells } of rows)
    for (const { status } of cells) if (status !== 'skip' && status !== 'idle') counts[status]++
  return t('entriesCount', counts)
}

export const WorkflowEntries = observer(function WorkflowEntries({ project, targets, inventory, steps, close, save }: Props) {
  const pages = project.entries ?? {}
  const keys = Object.keys(pages)
  const [selected, select] = useState(keys[0])
  const [editing, edit] = useState<string | undefined>(keys.length ? undefined : '')
  const [checks, setChecks] = useState(new Map<string, Snapshot>())
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<'busy' | 'failed'>()
  const current = useRef<string | undefined>(undefined)
  const summary = useRef<HTMLParagraphElement>(null)
  const connections = targets.map(({ key }) => groupConnection(targets, key) ?? '')
  const stale = targets.map(({ key }, i) => connections[i] !== groupConnection(inventory, key))
  const labels = deviceLabels(targets)
  const page = pages[selected]
  const snapshot = checks.get(selected)
  const rows = page && entries(page, targets, stale, snapshot)
  const applicable = rows?.some(row => row.cells.some(cell => cell.expected !== 'skip'))
  const states = {
    found: t('layoutCompareFound'), verify: t('entriesUnknown'), missing: t('entriesMissing'),
    exception: t('entriesException'), idle: t('entriesIdle'), skip: t('entriesSkip'),
  }

  function cancel() {
    const requestId = current.current
    current.current = undefined
    if (requestId) void main.phoneWorkflow({ command: 'cancel-layout', requestId }).catch(() => {})
  }
  useLayoutEffect(() => cancel, [])
  useLayoutEffect(() => {
    if (!reading && (snapshot || error)) {
      summary.current?.focus()
      summary.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [reading, selected, error, snapshot?.pages])

  function show(key: string) {
    setError(undefined)
    select(key)
  }
  function dismiss() {
    cancel()
    close()
  }
  function record(value?: Snapshot) {
    const next = new Map(checks)
    if (value) next.set(selected, value)
    else next.delete(selected)
    setChecks(next)
  }
  async function read() {
    if (!applicable || current.current || targets.length > maxDevices) return
    const requestId = window.crypto.randomUUID()
    current.current = requestId
    setReading(true)
    setError(undefined)
    record()
    try {
      const devices = targets.map(target => target.key)
      const { comparison, error } = await main.phoneWorkflow({
        command: 'check-entries', requestId, project, page: selected, devices, connections,
      })
      if (current.current !== requestId) return
      if (error || comparison?.length !== devices.length ||
          comparison.some((result, i) => result.device !== devices[i] ||
            (result.platform && result.platform !== targets[i].platform))) {
        setError(error === 'BUSY' ? 'busy' : 'failed')
      } else record({ pages: comparison, marks: new Map() })
    } catch {
      if (current.current === requestId) setError('failed')
    } finally {
      if (current.current === requestId) {
        current.current = undefined
        setReading(false)
      }
    }
  }

  if (editing !== undefined) return <EntryEditor project={project} existing={editing}
    cancel={() => keys.length ? edit(undefined) : close()} apply={(next, key) => {
      if (editing) record()
      save(next)
      if (!key) return close()
      show(key)
      edit(undefined)
    }} />

  return <Dialog title={t('entriesTitle')} size="wide" onDismiss={dismiss} contentClassName={Style.content}
    footer={<DialogFooter>
      <button type="button" data-entry-read="" data-tone="primary" disabled={!applicable || reading}
        onClick={() => void read()}>{t(reading ? 'layoutCompareReading' : 'entriesRead')}</button>
      <button type="button" data-entry-close="" onClick={dismiss}>{t(reading ? 'layoutCompareCancel' : 'close')}</button>
    </DialogFooter>}>
    <p>{t(targets.length ? 'entriesHint' : 'entriesNone')}</p>
    <div className={Style.entryBar}>
      <label>{t('entriesPage')}
        <select data-entry-page="" value={selected} disabled={reading} onChange={e => show(e.currentTarget.value)}>
          {keys.map(key => <option key={key}>{key}</option>)}
        </select>
      </label>
      <button type="button" data-entry-edit="" disabled={reading} onClick={() => edit(selected)}>{t('entriesEdit')}</button>
      <button type="button" data-entry-new="" disabled={reading || keys.length >= maxEntryPages}
        onClick={() => edit('')}>{t('entriesNew')}</button>
    </div>
    <strong>{t('entriesInfo', { app: page.app, anchor: page.anchor })}</strong>
    {!!targets.length && !applicable && <p role="status">{t('entriesNoTarget')}</p>}
    {checks.size > 0 && <div className={Style.checked}>
      <h3>{t('entriesPages')}</h3>
      {Array.from(checks, ([key, value]) =>
        <button type="button" key={key} data-entry-summary={key} disabled={reading} aria-pressed={key === selected}
          onClick={() => show(key)}>{key} · {summarize(entries(pages[key], targets, stale, value))}</button>)}
    </div>}
    {error && <p role="alert" tabIndex={-1} ref={summary}>{t(error === 'busy' ? 'flowBusy' : 'layoutLoadError')}</p>}
    {snapshot && <p role="status" tabIndex={-1} ref={summary}>{t('entriesReviewHint')}</p>}
    <div className={Style.results}>
      {rows.map(({ key, rule, cells }) => {
        const linked = steps.flatMap((step, i) => 'control' in step && step.control === key ? [i + 1] : [])
        return <section key={key} data-entry-control={key}>
          <h3>{key}{!!linked.length && ' · ' + t('entriesSteps', { steps: linked.join(', ') })}</h3>
          <p>{phonePlatforms.filter(p => rule.platforms.includes(p)).map(p => platformName(p) + ' · ' +
            t(rule.exceptions?.includes(p) ? 'entriesOptional' : 'entriesRequired')).join(' / ')}</p>
          <div className={Style.cells}>
            {cells.map(({ cell, status }, i) => {
              const { platform, key: device } = targets[i]
              const name = platformName(platform) + ' · ' + labels.get(device)!.label
              const index = key + '/' + i
              return <div key={device} className={Style.cell} data-entry-device={platform} data-status={status}>
                <h4>{name}</h4>
                <strong>{states[status]}</strong>
                {status === 'verify' && cell.status === 'verify' && <span>{layoutReasons[cell.reason]()}</span>}
                {status === 'found' && cell.status === 'found' && <>
                  <bdi>{cell.label || t('layoutCompareUnnamed')}</bdi>
                  <span>{t('layoutComparePosition', { x: (cell.x * 100).toFixed(2), y: (cell.y * 100).toFixed(2) })}</span>
                </>}
                {snapshot && !stale[i] && status !== 'skip' && <select data-entry-decision=""
                  aria-label={t('layoutCompareDecision', { name, control: key })}
                  value={snapshot.marks.get(index) ?? 'pending'} onChange={e => {
                    const marks = new Map(snapshot.marks).set(index, e.currentTarget.value as Decision)
                    record({ ...snapshot, marks })
                  }}>
                  <option value="pending">{t('inspectPending')}</option>
                  <option value="reviewed">{t('layoutCompareReviewed')}</option>
                  <option value="ignored">{t('inspectIgnored')}</option>
                </select>}
              </div>
            })}
          </div>
        </section>
      })}
    </div>
  </Dialog>
})
