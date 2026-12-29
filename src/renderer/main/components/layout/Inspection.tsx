// SPDX-License-Identifier: MIT
import { useMemo, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { Document, Element } from '@xmldom/xmldom'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { inspectLayout, type Finding } from '../../lib/layoutInspection'
import { inspectAccessibility, type AccessFinding } from '../../lib/layoutAccessibility'
import type { LayoutImage } from './LayoutPreview'
import { Localization, type PairReview, type Pinned } from './Localization'
import { Contrast, type ContrastReview } from './Contrast'
import Style from './Inspection.module.scss'

export interface InspectionPage {
  doc: Document
  image: LayoutImage
  platform: 'android' | 'harmony' | 'ios'
}
type Decision = 'pending' | 'confirmed' | 'ignored' | 'reviewed' | 'exception'
type Result = ReturnType<typeof inspectLayout>
type Selection = { selected: number; decisions: Record<number, Decision> }
type Section = 'geometry' | 'access' | 'localization' | 'contrast'
type Review = {
  doc: Document
  report: Result
  section: Section
  geometry: Selection
  access: Selection
  pair?: PairReview
  contrast?: ContrastReview
  density: string
}

export function useInspection(page: InspectionPage | undefined, locate: (element: Element) => void) {
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState<Review>()
  // The device + connection keyed parent owns this capture. Only an explicit
  // pin survives a refresh, never a match, selection or review decision.
  const [pinned, pin] = useState<Pinned>()
  // Reopening a capture preserves the user's judgements separately from the
  // findings. Never carry either across a new tree, even on the same device.
  if (review && review.doc !== page?.doc) {
    setReview(undefined)
    setOpen(false)
  }
  const show = () => {
    if (!page) return
    if (!review) setReview({
      doc: page.doc, report: inspectLayout(page.doc, page.image), section: pinned ? 'localization' : 'geometry', density: '',
      geometry: { selected: 0, decisions: {} }, access: { selected: 0, decisions: {} },
    })
    setOpen(true)
  }
  return {
    button: <button type="button" data-layout-inspect="" aria-haspopup="dialog" aria-expanded={open}
      disabled={!page} onClick={show}>{t('inspectTitle')}</button>,
    dialog: open && page && review && page.doc === review.doc && (
      <InspectionDialog page={page} review={review} change={setReview} close={() => setOpen(false)}
        locate={locate} pinned={pinned} pin={pin} />
    ),
  }
}

export function inspectionIssue(issue: NonNullable<Result['issue']>) {
  return {
    incomplete: t('inspectIncomplete'),
    mismatch: t('inspectMismatch'),
    limit: t('inspectLimit'),
  }[issue]
}

type Hint = Finding | AccessFinding

function findingLabel(kind: Hint['kind']) {
  return {
    small: t('inspectSmall'), unknownSize: t('inspectSizeUnknown'),
    missingName: t('inspectMissingName'), unknownName: t('inspectNameUnknown'),
    overflow: t('inspectOverflow'), truncated: t('inspectTruncated'),
    overlap: t('inspectOverlap'), ellipsis: t('inspectEllipsis'),
    scroll: t('inspectScroll'), layer: t('inspectLayer'),
  }[kind]
}

function evidence(kind: Hint['kind']) {
  return {
    small: t('inspectSmallBasis'), unknownSize: t('inspectSizeUnknownBasis'),
    missingName: t('inspectMissingNameBasis'), unknownName: t('inspectNameUnknownBasis'),
    overflow: t('inspectOverflowBasis'), truncated: t('inspectTruncatedBasis'),
    overlap: t('inspectOverlapBasis'), ellipsis: t('inspectEllipsisBasis'),
    scroll: t('inspectScrollBasis'), layer: t('inspectLayerBasis'),
  }[kind]
}

const InspectionDialog = observer(function InspectionDialog({ page, review, change, close, locate, pinned, pin }: {
  page: InspectionPage
  review: Review
  change: (next: Review) => void
  close: () => void
  locate: (element: Element) => void
  pinned?: Pinned
  pin: (next?: Pinned) => void
}) {
  const { section, density, pair } = review
  const { selected, decisions } = section === 'access' ? review.access : review.geometry
  const select = (selected: number, values = decisions) =>
    change({ ...review, [section]: { selected, decisions: values } })
  const { doc, image, platform } = page
  const manual = !density ? undefined : /^\d+(?:\.\d+)?$/.test(density) ? Number(density) : NaN
  const access = useMemo(() => section === 'access'
    ? inspectAccessibility(doc, image, platform, manual)
    : undefined, [doc, image, platform, manual, section])
  const { findings, issue } = access ?? review.report
  const active = findings[selected]
  const target = section === 'localization'
    ? pair && pair.matches.get(pair.index) === pair.candidate && pair.second[pair.candidate]?.element
    : section !== 'contrast' && active?.element
  const { width, height, url } = image
  const count = Object.values(decisions).filter(d => d !== 'pending').length
  return (
    <Dialog size="wide" title={t('inspectTitle')} onDismiss={close} closeLabel={t('close')}
      footer={target && (
        <DialogFooter>
          <button type="button" data-tone="primary" data-inspect-locate="" onClick={() => {
            close()
            locate(target)
          }}>{t('inspectLocate')}</button>
        </DialogFooter>
      )}>
      <div data-inspection="" className={Style.content}>
        <div className={Style.sections}>
          <button type="button" data-inspect-geometry="" aria-pressed={section === 'geometry'}
            onClick={() => change({ ...review, section: 'geometry' })}>{t('inspectGeometry')}</button>
          <button type="button" data-inspect-access="" aria-pressed={!!access}
            onClick={() => change({ ...review, section: 'access' })}>{t('inspectAccess')}</button>
          <button type="button" data-inspect-localization="" aria-pressed={section === 'localization'}
            onClick={() => change({ ...review, section: 'localization' })}>{t('localCompare')}</button>
          <button type="button" data-inspect-contrast="" aria-pressed={section === 'contrast'}
            onClick={() => change({ ...review, section: 'contrast' })}>{t('contrastTitle')}</button>
        </div>
        {section === 'contrast' ? (
          <Contrast image={image} review={review.contrast} change={contrast => change({ ...review, contrast })} />
        ) : section === 'localization' ? (
          <Localization page={page} pinned={pinned} pin={pin} pair={pair} issue={issue}
            change={pair => change({ ...review, pair })} findingLabel={findingLabel} issueLabel={inspectionIssue} />
        ) : <>
        {access ? (
          <AccessBasis platform={platform} report={access} density={density}
            update={value => change({ ...review, density: value, access: { selected: 0, decisions: {} } })} />
        ) : <p>{t('inspectGuidance')}</p>}
        {issue ? <p role="alert">{inspectionIssue(issue)}</p> : !active ? (
          <p role="status">{t(access ? 'inspectAccessEmpty' : 'inspectEmpty')}</p>
        ) : (
          <div className={Style.split}>
            <figure>
              <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={findingLabel(active.kind)}>
                <image width={width} height={height} href={url} preserveAspectRatio="none" />
                <rect data-inspect-region="" x={active.box[0]} y={active.box[1]}
                  width={active.box[2]} height={active.box[3]} vectorEffect="non-scaling-stroke" />
              </svg>
              <figcaption aria-live="polite">
                <strong>{selected + 1} · {findingLabel(active.kind)}</strong>
                <span>{t(page.platform === 'ios' ? 'inspectPoints' : 'inspectPixels', {
                  x: active.box[0], y: active.box[1], width: active.box[2], height: active.box[3],
                })}</span>
                {access && 'size' in active && active.size && (
                  <strong>{t('inspectMeasured', {
                    w: active.size[0].toFixed(2), h: active.size[1].toFixed(2), unit: access.unit,
                  })}</strong>
                )}
                {evidence(active.kind)}
              </figcaption>
            </figure>
            <section>
              <p role="status">{t('inspectCount', { count, total: findings.length })}</p>
              <ol>
                {findings.map(({ kind }, index) => (
                  <li key={index} data-inspect-kind={kind} data-active={selected === index}>
                    <button type="button" data-inspect-show="" aria-pressed={selected === index}
                      onClick={() => select(index)}>
                      {index + 1} · {findingLabel(kind)}
                    </button>
                    <select data-inspect-decision="" aria-label={t('inspectDecision', { index: index + 1 })}
                      value={decisions[index] ?? 'pending'} onChange={event =>
                        select(index, { ...decisions, [index]: event.currentTarget.value as Decision })}>
                      <option value="pending">{t('inspectPending')}</option>
                      {access ? <>
                        <option value="reviewed">{t('layoutCompareReviewed')}</option>
                        <option value="exception">{t('inspectException')}</option>
                      </> : <>
                        <option value="confirmed">{t('inspectConfirmed')}</option>
                        <option value="ignored">{t('inspectIgnored')}</option>
                      </>}
                    </select>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
        </>}
      </div>
    </Dialog>
  )
})

const AccessBasis = observer(function AccessBasis({ platform, report, density, update }: {
  platform: InspectionPage['platform']
  report: ReturnType<typeof inspectAccessibility>
  density: string
  update: (value: string) => void
}) {
  const android = platform === 'android'
  const { unit, threshold, scale, basis } = report
  const name = android ? t('mcpAndroid') : platform === 'harmony' ? t('mcpHarmony') : 'iOS'
  const invalid = !!density && basis === 'unknown'
  return (
    <div className={Style.basis} data-inspect-basis={basis}>
      <div>
        <strong>{t('inspectReference', { platform: name, threshold, unit })}</strong>
        <span>{basis === 'points' ? t('inspectWdaPoints') : scale
          ? t(basis === 'manual' ? 'inspectManual' : 'inspectReported', { scale, unit })
          : t('inspectNoDensity')}</span>
      </div>
      {platform !== 'ios' && (
        <label>{t(android ? 'inspectDpi' : 'inspectVp')}
          <input data-inspect-density="" value={density} inputMode={android ? 'numeric' : 'decimal'}
            maxLength={12} autoComplete="off" aria-invalid={invalid}
            onChange={e => update(e.currentTarget.value)} />
        </label>
      )}
      {invalid && <p role="alert">{t(android ? 'inspectInvalidDpi' : 'inspectInvalidVp')}</p>}
      <p>{t('inspectAccessHint')}</p>
    </div>
  )
})
