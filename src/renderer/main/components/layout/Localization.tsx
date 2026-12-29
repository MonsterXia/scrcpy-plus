// SPDX-License-Identifier: MIT
import { useMemo } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { compareItems, pairLayouts, type Item } from '../../lib/layoutLocalization'
import type { Finding, LayoutIssue } from '../../lib/layoutInspection'
import type { InspectionPage } from './Inspection'
import Style from './Inspection.module.scss'

export interface Pinned {
  page: InspectionPage
  language: 'zh' | 'en'
}
type Decision = 'pending' | 'reviewed' | 'ignored'
export type PairReview = ReturnType<typeof pairLayouts> & {
  index: number
  candidate: number
  manual: Set<number>
  decisions: Map<number, Decision>
}

type Props = {
  page: InspectionPage
  pinned?: Pinned
  pin: (value?: Pinned) => void
  issue?: LayoutIssue
  pair?: PairReview
  change: (value?: PairReview) => void
  findingLabel: (kind: Finding['kind']) => string
  issueLabel: (issue: LayoutIssue) => string
}

export const Localization = observer(function Localization({
  page, pinned, pin, issue, pair, change, findingLabel, issueLabel,
}: Props) {
  const { doc, image, platform } = page
  const compared = useMemo(() => pinned && pinned.page.doc !== doc && !issue && !pair
    ? pairLayouts(pinned.page, { doc, image, platform }) : pair, [pinned, doc, image, platform, issue, pair])
  const zh = t('localChinese'), en = t('localEnglish')
  if (!pinned) return issue ? <p role="alert">{issueLabel(issue)}</p> : <>
    <p>{t('localHow')}</p>
    <div className={Style.localActions}>
      <button type="button" data-local-pin="zh" onClick={() => pin({ page, language: 'zh' })}>{t('localPinZh')}</button>
      <button type="button" data-local-pin="en" onClick={() => pin({ page, language: 'en' })}>{t('localPinEn')}</button>
    </div>
  </>
  const first = pinned.language === 'zh' ? zh : en
  const second = pinned.language === 'zh' ? en : zh
  const error = issue ?? compared?.issue
  const message = error === 'orientation' ? t('localOrientation') : error === 'app' ? t('localApp')
    : error === 'empty' ? t('localEmpty') : error && issueLabel(error)
  const index = pair?.index ?? 0
  const candidate = pair?.candidate ?? -1
  const left = pair?.first[index]
  const right = pair?.second[candidate]
  const linked = pair?.matches.get(index)
  const matched = linked !== undefined && linked === candidate
  const taken = new Set(pair?.matches.values())
  const labels = {
    wrap: t('localWrap'), position: t('localPosition'), truncation: t('localTruncation'),
    overflow: t('localOverflow'), overlap: t('localOverlap'),
  }
  const summaries = pair?.first.map((source, i) => {
    const linked = pair.second[pair.matches.get(i) ?? -1]
    if (!linked) return
    const changes = compareItems(source, linked, pinned.page.image, image)
    return (Object.keys(changes) as (keyof typeof changes)[]).filter(k => changes[k])
  })
  const reasons = summaries?.[index]

  function assign(value: number) {
    if (!pair) return
    const matches = new Map(pair.matches)
    const decisions = new Map(pair.decisions)
    decisions.delete(index)
    if (value < 0) matches.delete(index)
    else matches.set(index, value)
    change({ ...pair, candidate: value, matches, decisions, manual: new Set(pair.manual).add(index) })
  }

  function frame(source: InspectionPage, title: string, side: 'first' | 'second', item?: Item) {
    const { width, height, url } = source.image
    const box = item?.box
    return (
      <figure>
        <figcaption>
          <strong>{title}</strong>
          {pair && <select aria-label={title} data-local-first={side === 'first' ? '' : undefined}
            data-local-second={side === 'second' ? '' : undefined} value={side === 'first' ? index : candidate}
            onChange={e => {
              const value = Number(e.currentTarget.value)
              if (side === 'first') change({ ...pair, index: value, candidate: pair.matches.get(value) ?? -1 })
              else change({ ...pair, candidate: value })
            }}>
            {side === 'second' && <option value={-1}>{t('localSelect')}</option>}
            {pair[side].map((control, i) => (
              <option key={i} value={i} disabled={side === 'second' && taken.has(i) && i !== linked}>
                {i + 1} · {control.text.slice(0, 100)}
                {side === 'first' && (!summaries?.[i] ? ' · ' + t('localSelect')
                  : summaries[i].map(k => ' · ' + labels[k]).join(''))}
                {control.id && ' · ' + control.id.slice(0, 80)}
              </option>
            ))}
          </select>}
        </figcaption>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
          <image width={width} height={height} href={url} preserveAspectRatio="none" />
          {box && <rect data-local-region="" x={box[0]} y={box[1]} width={box[2]} height={box[3]}
            vectorEffect="non-scaling-stroke" />}
        </svg>
        {item && box && <div>
          <span>{t(platform === 'ios' ? 'inspectPoints' : 'inspectPixels', {
            x: box[0], y: box[1], width: box[2], height: box[3],
          })}</span>
          <div>{item.lines === undefined ? t('localUnknown') : t('localLines', { count: item.lines })}
            {item.kinds.map(k => <strong key={k}> · {findingLabel(k)}</strong>)}</div>
        </div>}
      </figure>
    )
  }

  return (
    <div className={Style.localization}>
      <div className={Style.localActions}>
        <strong>{pair ? t('localMatched', { count: pair.matches.size, total: pair.first.length })
          : t('localPinned', { language: first })}</strong>
        <button type="button" data-local-clear="" onClick={() => { change(); pin() }}>{t('localClear')}</button>
      </div>
      {message ? <p role="alert">{message}</p> : !compared ? (
        <p role="status">{t('localNext', { language: second })}</p>
      ) : <>
        <div className={`${Style.split} ${Style.frames}`}>
          {frame(pinned.page, first, 'first', left)}
          {frame(page, second, 'second', right)}
        </div>
        {!pair ? <>
          {compared.pageConflict && <p role="alert">{t('localConflict')}</p>}
          <p>{t('localCheck', { language: second })}</p>
          <button type="button" data-local-confirm="" onClick={() => change({
            ...compared, index: 0, candidate: compared.matches.get(0) ?? -1,
            manual: new Set(), decisions: new Map(),
          })}>{t('localConfirm')}</button>
        </> : <section data-local-result="" aria-live="polite">
          {matched && reasons ? <>
            <div className={Style.localActions}>
              <span>{t(pair.manual.has(index) ? 'localUser' : 'localId')}</span>
              <button type="button" onClick={() => assign(-1)}>{t('localRelease')}</button>
              <select data-local-decision="" aria-label={t('inspectDecision', { index: index + 1 })}
                value={pair.decisions.get(index) ?? 'pending'}
                onChange={e => change({ ...pair, decisions: new Map(pair.decisions).set(index, e.currentTarget.value as Decision) })}>
                <option value="pending">{t('inspectPending')}</option>
                <option value="reviewed">{t('layoutCompareReviewed')}</option>
                <option value="ignored">{t('inspectIgnored')}</option>
              </select>
            </div>
            <p role="status">{reasons.length ? reasons.map(key =>
              <strong data-local-change={key} key={key}>{labels[key]}</strong>) : t('localUnchanged')}</p>
            <p>{t('localHint')}</p>
          </> : <>
            <p>{t('localManual')}</p>
            <button type="button" data-local-match="" disabled={!right} onClick={() => assign(candidate)}>
              {t('localMatch')}
            </button>
          </>}
        </section>}
      </>}
    </div>
  )
})
