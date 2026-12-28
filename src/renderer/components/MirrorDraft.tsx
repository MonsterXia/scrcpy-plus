// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportAction, ReportHistory } from 'common/problemReport'
import { maxSteps, workflowKeys } from 'common/automation/workflow'
import { copyText } from 'share/renderer/lib/clipboard'
import { describeStep } from './ReportSteps'
import { confirmedGeometry, initialRows, mirrorScript, reviewRows, type DraftRow } from './mirrorReproduction'
import Style from './MirrorDraft.module.scss'

const Fields = observer(function Fields({ row, source, change }: {
  row: DraftRow
  source?: ReportAction
  change: (next: DraftRow) => void
}) {
  const { kind, values } = row
  const set = (field: keyof typeof values, value: string) =>
    change({ ...row, values: { ...values, [field]: value } })
  const number = (field: keyof typeof values, label: string, min = 0, max = 1) =>
    <label>{label}
      <input type="number" data-duration={field === 'durationMs' || undefined} min={min} max={max}
        step={max === 1 ? 'any' : 1} value={values[field] ?? ''} onChange={e => set(field, e.target.value)} />
    </label>
  if (kind === 'pause') return number('ms', t('mirrorDraftPause'), 1, 30000)
  if (kind === 'keys') {
    const labels = {
      enter: t('flowEnter'), backspace: t('flowBackspace'), tab: t('flowTab'),
      up: t('flowSwipeUp'), down: t('flowSwipeDown'), left: t('flowSwipeLeft'), right: t('flowSwipeRight'),
    }
    return <label>{t('mirrorDraftKey')}
      <select value={values.key ?? ''} onChange={e => set('key', e.target.value)}>
        <option value="">{t('mirrorDraftMissing')}</option>
        {workflowKeys.map(key => <option key={key} value={key}>{labels[key]}</option>)}
      </select>
    </label>
  }
  if (kind === 'power' || kind === 'volumeUp' || kind === 'volumeDown') return <p>{t('mirrorDraftUnsupported')}</p>
  if (kind !== 'tap' && kind !== 'swipe' && kind !== 'scroll' && kind !== 'gesture') return null
  const fixed = confirmedGeometry(source)
  return <>
    {kind === 'gesture' && <label>{t('mirrorDraftGesture')}
      <select value={values.gesture ?? ''} onChange={e => set('gesture', e.target.value)}>
        <option value="">{t('mirrorDraftMissing')}</option>
        <option value="tap">{t('reportTap')}</option>
        <option value="hold">{t('mirrorDraftHold')}</option>
      </select>
    </label>}
    <label>{t('flowDirectionLock')}
      <select data-orientation value={values.orientation ?? ''} onChange={e => set('orientation', e.target.value)}>
        <option value="">{t('mirrorDraftMissing')}</option>
        <option value="portrait">{t('flowPortrait')}</option>
        <option value="landscape">{t('flowLandscape')}</option>
      </select>
    </label>
    {(!fixed || kind === 'scroll') && <>
      {number('x', t('flowRatioX'))}
      {number('y', t('flowRatioY'))}
    </>}
    {!fixed && kind === 'scroll' && <>
      {number('dx', t('mirrorDraftDx'), -1)}
      {number('dy', t('mirrorDraftDy'), -1)}
    </>}
    {!fixed && kind === 'swipe' && <>
      {number('toX', t('mirrorDraftToX'))}
      {number('toY', t('mirrorDraftToY'))}
    </>}
    {kind === 'swipe' && number('durationMs', t('mirrorDraftDuration'), 1, 10000)}
    {kind === 'gesture' && values.gesture === 'hold' && number('durationMs', t('mirrorDraftHoldMs'), 1, 10000)}
  </>
})

const Preview = observer(function Preview({ json }: { json: string }) {
  const [copied, setCopied] = useState<boolean>()
  const revision = useRef(0)
  useLayoutEffect(() => () => { revision.current++ }, [])
  async function copy() {
    const id = ++revision.current
    const current = () => id === revision.current
    setCopied(undefined)
    const result = await copyText(json, current).catch(() => false)
    if (current()) setCopied(result)
  }
  return <>
    <p>{t('mirrorDraftApply')}</p>
    <pre data-draft-json>{json}</pre>
    <button type="button" data-copy-draft onClick={copy}>{t('flowCopy')}</button>
    {copied !== undefined && <p role={copied ? 'status' : 'alert'}>{t(copied ? 'flowCopied' : 'flowCopyFailed')}</p>}
  </>
})

const Editor = observer(function Editor({ history, indices }: { history: ReportHistory; indices: number[] }) {
  const [issueId] = useState(() => window.crypto.randomUUID())
  const [rows, setRows] = useState(() => initialRows(history, indices))
  const [confirmed, confirm] = useState(false)
  const [json, preview] = useState('')
  const [position, insertAt] = useState(0)
  const [extra, setExtra] = useState('')
  const choices = {
    tap: t('reportTap'), swipe: t('reportSwipe'), scroll: t('reportScroll'), keys: t('flowKey'),
    input: t('flowType'), home: t('home'), back: t('back'), pause: t('flowPause'),
  }
  const checked = reviewRows(history, rows)
  const ready = !extra && checked.every(Boolean)
  function edit(next: DraftRow[]) {
    setRows(next)
    insertAt(Math.min(position, next.length))
    confirm(false)
    preview('')
  }
  function add() {
    if (!Object.hasOwn(choices, extra) || rows.length >= maxSteps) return
    const newRow = { kind: extra as keyof typeof choices, values: {} }
    edit([...rows.slice(0, position), newRow, ...rows.slice(position)])
    setExtra('')
    insertAt(position + 1)
  }
  return <>
    <p>{t('mirrorDraftHelp')}</p>
    {history.truncated && <p>{t('mirrorDraftTruncated')}</p>}
    {indices.length !== history.steps.length && <p>{t('reproMissing')}</p>}
    <ol>
      {rows.map((row, i) => {
        const source = row.source ? history.steps[row.source - 1] : undefined
        const step = checked[i]
        return <li key={i}>
          {source ? '#' + row.source + ' · ' + describeStep(source)
            : t('mirrorDraftExtra') + ' · ' + choices[row.kind as keyof typeof choices]}
          {!step && <strong> · {t('mirrorDraftMissing')}</strong>}
          {step?.action === 'type' && <p>{step.variable} · {t('reproEmpty')}</p>}
          <Fields source={source} row={row} change={next => edit(rows.map((old, j) => i === j ? next : old))} />
          {!source && <button type="button" onClick={() => edit(rows.filter((_, j) => j !== i))}>{t('flowDelete')}</button>}
        </li>
      })}
    </ol>
    <label>{t('mirrorDraftInsert')}
      <select value={position} onChange={e => insertAt(Number(e.target.value))}>
        <option value={0}>{t('mirrorDraftStart')}</option>
        {rows.map((_, i) => <option key={i} value={i + 1}>{t('mirrorDraftAfter', { index: i + 1 })}</option>)}
      </select>
    </label>
    <label>{t('mirrorDraftExtra')}
      <select value={extra} disabled={rows.length >= maxSteps} onChange={e => {
        setExtra(e.target.value)
        confirm(false)
        preview('')
      }}>
        <option value="">—</option>
        {Object.entries(choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <button type="button" disabled={!extra || rows.length >= maxSteps} onClick={add}>{t('flowAdd')}</button>
    <label><input type="checkbox" data-confirm-draft checked={confirmed} disabled={!ready} onChange={e => {
      confirm(e.target.checked)
      preview('')
    }} />{t('mirrorDraftConfirm')}</label>
    <button type="button" data-preview-draft disabled={!ready || !confirmed} onClick={() => {
      const script = mirrorScript(history, indices, issueId, rows)
      if (script) preview(JSON.stringify(script, null, 2))
    }}>{t('mirrorDraftPreview')}</button>
    {json && <Preview json={json} />}
  </>
})

export default observer(function MirrorDraft({ history, steps }: { history: ReportHistory; steps: ReportAction[] }) {
  const [open, setOpen] = useState(false)
  const indices = history.steps.flatMap((step, i) => steps.includes(step) ? [i + 1] : [])
  if (!indices.length) return null
  return <details data-mirror-draft className={Style.draft} open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t('mirrorDraftTitle')}</summary>
    {open && <Editor key={indices.join(',')} history={history} indices={indices} />}
  </details>
})
