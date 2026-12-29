// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { HistoryEntry, SmokeRecord } from 'common/automation/workflowHistory'
import { entryTitle, platformName, smokeNotes, verdictLabel } from 'common/automation/workflowLabels'
import {
  canPair, changes, comparable, compareRuns, measured, versionRun, type VersionRun,
} from 'common/automation/versionComparison'
import { copyText } from 'share/renderer/lib/clipboard'
import Style from './VersionComparison.module.scss'

function deviceTitle(row: SmokeRecord) {
  return [...smokeNotes(row, false), verdictLabel(row.verdict)].join(' · ')
}

function choice(entry: VersionRun) {
  const versions = entry.smoke.filter(measured).map(row =>
    platformName(row.platform) + ' ' + t('smokeBuild', {
      version: row.installed!.version, build: row.installed!.versionCode!,
    }))
  return [entryTitle(entry), entry.version.slice(0, 12), ...new Set(versions)].join(' · ')
}

function stepLabel(state?: SmokeRecord['steps'][number]) {
  if (!state) return t('versionMissing')
  return {
    passed: t('versionStepOk'), failed: t('flowFailed'), cancelled: t('flowInterrupted'),
    unknown: t('flowUnknown'), completed: t('flowLostScreen'), skipped: t('versionSkipped'), unrun: t('historyUnrun'),
  }[state]
}

type Comparison = NonNullable<ReturnType<typeof compareRuns>>

const Report = observer(function Report({ base, next, comparison }: {
  base: VersionRun; next: VersionRun; comparison: Comparison
}) {
  const [copied, setCopied] = useState<boolean>()
  const region = useRef<HTMLElement>(null)
  useEffect(() => { region.current?.focus() }, [])
  const labels = {
    new: t('versionNew'), persistent: t('versionPersistent'), fixed: t('versionFixed'),
    untested: t('smokeUntested'), passed: t('versionBoth'),
  }
  const counts = changes.map(key => t('versionStepCount', { label: labels[key], count: comparison.counts[key] }))
  const header = [
    t('versionContext', { version: base.version.slice(0, 12), steps: base.steps }),
    t('versionReportRun', { side: t('versionBase'), entry: entryTitle(base) }),
    t('versionReportRun', { side: t('versionNext'), entry: entryTitle(next) }),
  ]
  const rows = comparison.rows.map(({ left, right, steps }) => ({
    before: t('versionReportRun', { side: t('versionBase'), entry: left ? deviceTitle(left) : t('versionMissing') }),
    after: t('versionReportRun', { side: t('versionNext'), entry: right ? deviceTitle(right) : t('versionMissing') }),
    steps: steps.map(({ index, before, after, result }) => ({
      result, text: t('versionReportLine', {
        step: t('versionStep', { index }), before: stepLabel(before), after: stepLabel(after), result: labels[result],
      }),
    })),
  }))
  // Copy exactly the displayed fields. No workflow text, identifiers, user
  // input or unprojected properties from the history file are serialized.
  const copy = () => copyText([
    t('versionCompare'), ...header, t('versionReadOnly'), counts.join(' · '),
    ...rows.flatMap(row => ['', row.before, row.after, ...row.steps.map(step => step.text)]),
  ].join('\n')).then(setCopied)
  return <section data-flow="compare-report" ref={region} tabIndex={0} aria-label={t('versionResult')} className={Style.report}>
    <div className={Style.heading}>
      <h3>{t('versionResult')}</h3>
      <button type="button" data-action="compare-copy" onClick={() => void copy()}>{t('versionCopy')}</button>
    </div>
    {copied !== undefined && <p role="status">{t(copied ? 'flowNumberedReportCopied' : 'flowReportCopyFailed')}</p>}
    {header.map(line => <p key={line}>{line}</p>)}
    <p>{t('versionReadOnly')}</p>
    <div className={Style.counts}>{counts.map((item, i) =>
      <strong key={item} data-total={changes[i]}>{item}</strong>)}</div>
    {rows.map((row, i) => <section key={i} className={Style.pair}>
      <strong>{row.before}</strong>
      <strong>{row.after}</strong>
      <ol>{row.steps.map(({ result, text }, step) => <li key={step} data-change={result}>{text}</li>)}</ol>
    </section>)}
  </section>
})

const Pairing = observer(function Pairing({ base, next }: { base: VersionRun; next: VersionRun }) {
  const [matches, setMatches] = useState<(number | undefined)[]>(() => base.smoke.map(() => undefined))
  const [confirmed, setConfirmed] = useState(false)
  const [show, setShow] = useState(false)
  const comparison = compareRuns(base, next, matches, confirmed)
  return <>
    <p>{t('versionContext', { version: base.version.slice(0, 12), steps: base.steps })}</p>
    <p>{t('versionConditions')}</p>
    {base.smoke.map((row, index) => <div key={index} className={Style.pair}>
      <strong>{deviceTitle(row)}</strong>
      <label>{t('versionPair', { slot: row.slot! })}
        <select data-pair={index} value={matches[index] ?? ''}
          disabled={!next.smoke.some(other => canPair(row, other))}
          onChange={event => {
            const value = event.currentTarget.value
            setMatches(matches.map((item, i) => i === index ? (value ? Number(value) : undefined) : item))
            setConfirmed(false)
            setShow(false)
          }}>
          <option value="">{t('versionUnpaired')}</option>
          {next.smoke.map((other, j) => canPair(row, other) &&
            <option key={j} value={j} disabled={matches.includes(j) && matches[index] !== j}>
              {deviceTitle(other)}
            </option>)}
        </select>
      </label>
      {matches[index] !== undefined && <p>{deviceTitle(next.smoke[matches[index]])}</p>}
    </div>)}
    {next.smoke.map((row, i) => !matches.includes(i) && <p key={i}>
      {t('versionReportRun', { side: t('versionNext'), entry: deviceTitle(row) })} · {t('versionUnpaired')}
    </p>)}
    <label className={Style.confirm}>
      <input type="checkbox" data-flow="compare-confirm" checked={confirmed}
        onChange={event => { setConfirmed(event.currentTarget.checked); setShow(false) }} />
      {t('versionConfirm')}
    </label>
    <button type="button" data-action="compare-show" disabled={!comparison} onClick={() => setShow(true)}>
      {t('versionShow')}
    </button>
    {show && comparison && <Report base={base} next={next} comparison={comparison} />}
  </>
})

export const VersionComparison = observer(function VersionComparison({ entries, back }: {
  entries: HistoryEntry[]; back: () => void
}) {
  const [baseId, setBaseId] = useState('')
  const [nextId, setNextId] = useState('')
  const eligible = entries.filter(versionRun).reverse()
  const base = eligible.find(entry => String(entry.id) === baseId)
  const candidates = base ? eligible.filter(entry => comparable(base, entry)) : []
  const next = candidates.find(entry => String(entry.id) === nextId)
  const option = (entry: VersionRun) => <option key={entry.id} value={entry.id}>{choice(entry)}</option>
  return <div className={Style.comparison}>
    <div className={Style.heading}>
      <h3>{t('versionCompare')}</h3>
      <button type="button" data-action="compare-back" onClick={back}>{t('versionBack')}</button>
    </div>
    <p>{t('versionCompareGuide')}</p>
    {eligible.length < 2 ? <p role="status">{t('versionNoRuns')}</p> : <>
      <label>{t('versionBase')}
        <select data-flow="compare-base" value={baseId}
          onChange={event => { setBaseId(event.currentTarget.value); setNextId('') }}>
          <option value="">{t('versionSelect')}</option>
          {eligible.map(option)}
        </select>
      </label>
      <label>{t('versionNext')}
        <select data-flow="compare-next" disabled={!candidates.length} value={nextId}
          onChange={event => setNextId(event.currentTarget.value)}>
          <option value="">{t('versionSelect')}</option>
          {candidates.map(option)}
        </select>
      </label>
      {base && !candidates.length && <p role="status">{t('versionNoMatch')}</p>}
      {base && next && <Pairing key={base.id + '/' + next.id} base={base} next={next} />}
    </>}
  </div>
})
