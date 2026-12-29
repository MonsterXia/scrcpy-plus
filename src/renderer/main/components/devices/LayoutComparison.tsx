// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { LayoutPage, LayoutReason } from 'common/automation/layoutComparison'
import { maxDevices } from 'common/automation/workflow'
import { platformName } from 'common/automation/workflowLabels'
import { mappedControl, type WorkflowProject } from 'common/automation/workflowProject'
import { groupConnection } from 'common/automation/workflowRetry'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { deviceLabels } from './deviceProfiles'
import Style from './LayoutComparison.module.scss'

interface Props {
  project: WorkflowProject
  targets: ITarget[]
  close: () => void
}

export const layoutReasons: Record<LayoutReason, () => string> = {
  unmapped: () => t('layoutCompareUnmapped'),
  page: () => t('layoutComparePage'),
  unavailable: () => t('layoutCompareUnavailable'),
  ambiguous: () => t('flowAmbiguous'),
  orientation: () => t('layoutCompareOrientation'),
  truncated: () => t('tapControlTruncated'),
  unsafe: () => t('layoutCompareUnsafe'),
  changed: () => t('layoutCompareChanged'),
}

function mappedLabel(project: WorkflowProject, control: string, page: LayoutPage) {
  const selector = page.platform && mappedControl(project, control, page.platform)
  return selector && 'label' in selector ? selector.label : undefined
}

function percent(ratio: number) {
  return (ratio * 100).toFixed(2)
}

function describe(project: WorkflowProject, control: string, page: LayoutPage, reference?: LayoutPage) {
  const cell = page.cells[control]
  if (cell.status === 'verify') return <>
    <strong>{t('layoutCompareVerify')}</strong>
    <span>{layoutReasons[cell.reason]()}</span>
  </>
  if (cell.status === 'missing') return <strong>{t('tapControlMissing')}</strong>

  const base = reference?.cells[control]
  const x = percent(cell.x)
  const y = percent(cell.y)
  const moved = base?.status === 'found' && (x !== percent(base.x) || y !== percent(base.y))
  const renamed = base?.status === 'found' && !!base.label && !!cell.label && base.label !== cell.label
  const alias = renamed && reference &&
    base.label === mappedLabel(project, control, reference) && cell.label === mappedLabel(project, control, page)
  return <>
    <strong>{t('layoutCompareFound')}</strong>
    <bdi>{cell.label || t('layoutCompareUnnamed')}</bdi>
    <span data-layout="position">{t('layoutComparePosition', { x, y })}</span>
    {renamed && <span data-layout={alias ? 'alias' : 'renamed'}>
      {t(alias ? 'layoutCompareAlias' : 'layoutCompareRenamed')}
    </span>}
    {moved && <span data-layout="moved">{t('layoutCompareMoved')}</span>}
    {base?.status !== 'found' && <span>{t('layoutCompareNoBase')}</span>}
  </>
}

type Result = 'reading' | 'busy' | 'failed' | { id: string; pages: LayoutPage[] }

export const LayoutComparison = observer(function LayoutComparison({ project, targets, close }: Props) {
  const apps = Object.keys(project.apps)
  const keys = Object.keys(project.controls ?? {})
  const [app, setApp] = useState(apps[0])
  const [anchor, setAnchor] = useState(keys[0])
  const [excluded, setExcluded] = useState<string[]>([])
  const [result, setResult] = useState<Result>()
  const current = useRef<string | undefined>(undefined)
  const summary = useRef<HTMLParagraphElement>(null)
  const choices = keys.filter(key => key !== anchor)
  const controls = choices.filter(key => !excluded.includes(key))
  const all = controls.length === choices.length
  const reading = result === 'reading'
  const ready = !!app && !!anchor && !!controls.length && targets.length >= 2 && targets.length <= maxDevices
  const labels = deviceLabels(targets)
  const names = targets.map(target => platformName(target.platform) + ' · ' + labels.get(target.key)!.label)
  const capture = typeof result === 'object' ? result : undefined
  const reference = capture?.pages.find(page => page.orientation)

  function cancel() {
    const requestId = current.current
    current.current = undefined
    if (requestId) void main.phoneWorkflow({ command: 'cancel-layout', requestId }).catch(() => {})
  }
  useLayoutEffect(() => cancel, [])
  useLayoutEffect(() => {
    summary.current?.focus()
    summary.current?.scrollIntoView({ block: 'start' })
  }, [result])

  function dismiss() {
    cancel()
    close()
  }

  async function read() {
    if (!ready || current.current) return
    const requestId = window.crypto.randomUUID()
    current.current = requestId
    setResult('reading')
    try {
      const devices = targets.map(target => target.key)
      const { comparison, error } = await main.phoneWorkflow({
        command: 'compare-layout', requestId, project, app, anchor, controls, devices,
        connections: devices.map(key => groupConnection(targets, key) ?? ''),
      })
      if (current.current !== requestId) return
      if (error || comparison?.length !== devices.length ||
          comparison.some((page, index) => page.device !== devices[index])) {
        setResult(error === 'BUSY' ? 'busy' : 'failed')
      } else {
        setResult({ id: requestId, pages: comparison })
      }
    } catch {
      if (current.current === requestId) setResult('failed')
    } finally {
      if (current.current === requestId) current.current = undefined
    }
  }

  return <Dialog title={t('layoutCompareTitle')} size="wide" onDismiss={dismiss} contentClassName={Style.content}
    footer={<DialogFooter>
      <button type="button" data-action="layout-read" data-tone="primary" disabled={!ready || reading}
        onClick={() => void read()}>
        {reading ? t('layoutCompareReading') : t('layoutCompareRead', { count: targets.length })}
      </button>
      <button type="button" data-action="layout-close" onClick={dismiss}>
        {t(reading ? 'layoutCompareCancel' : 'close')}
      </button>
    </DialogFooter>}>
    <p>{t('layoutCompareHint')}</p>
    {!capture && <ul className={Style.devices}>
      {targets.map(({ key }, index) => <li key={key}>{names[index]}</li>)}
    </ul>}
    <fieldset disabled={reading} onChange={() => setResult(undefined)}>
      <div className={Style.fields}>
        <label>{t('flowProjectSelect')}
          <select data-layout="app" value={app} onChange={event => setApp(event.currentTarget.value)}>
            {apps.map(key => <option key={key} value={key}>{key}</option>)}
          </select>
        </label>
        <label>{t('layoutCompareAnchor')}
          <select data-layout="anchor" value={anchor} onChange={event => setAnchor(event.currentTarget.value)}>
            {keys.map(key => <option key={key} value={key}>{key}</option>)}
          </select>
        </label>
      </div>
      <div className={Style.heading}>
        <h3>{t('layoutCompareControls', { count: controls.length })}</h3>
        <button type="button" data-action="layout-toggle" onClick={() => {
          setExcluded(all ? choices : [])
          setResult(undefined)
        }}>{t(all ? 'flowDeselect' : 'flowSelectAll')}</button>
      </div>
      <div className={Style.choices}>
        {choices.map(key => <label key={key}>
          <input type="checkbox" data-layout-control={key} checked={controls.includes(key)}
            onChange={event => setExcluded(event.currentTarget.checked
              ? excluded.filter(item => item !== key) : [...excluded, key])} />
          <span>{key}</span>
        </label>)}
      </div>
    </fieldset>
    {!controls.length && <p role="status">{t('layoutCompareChoose')}</p>}
    {(result === 'busy' || result === 'failed') && <p ref={summary} tabIndex={-1} role="alert">
      {t(result === 'busy' ? 'flowBusy' : 'layoutLoadError')}
    </p>}
    {capture && <div key={capture.id} className={Style.results}>
      <p ref={summary} tabIndex={0} role="status">
        {reference ? t('layoutCompareReference', {
          name: names[capture.pages.indexOf(reference)],
          orientation: t(reference.orientation === 'portrait' ? 'flowPortrait' : 'flowLandscape'),
        }) : t('layoutCompareNoReference')}
      </p>
      {reference && <p>{t('layoutCompareReview')}</p>}
      {controls.map(control => <section key={control} data-layout-row={control}>
        <h3>{control}</h3>
        <div className={Style.cells}>
          {capture.pages.map((page, index) => {
            const cell = page.cells[control]
            const name = names[index]
            return <div key={page.device} className={Style.cell} data-layout-device={page.device}
              data-status={cell.status} data-reason={cell.status === 'verify' ? cell.reason : undefined}>
              <h4>{name}</h4>
              {describe(project, control, page, reference)}
              {cell.status !== 'verify' && <select data-layout="review" defaultValue=""
                aria-label={t('layoutCompareDecision', { name, control })}>
                <option value="">{t('reviewUnset')}</option>
                <option value="reviewed">{t('layoutCompareReviewed')}</option>
                <option value="expected">{t('layoutCompareExpected')}</option>
              </select>}
            </div>
          })}
        </div>
      </section>)}
    </div>}
  </Dialog>
})
