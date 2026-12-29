// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { Document, Element } from '@xmldom/xmldom'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { inspectLayout, type Finding } from '../../lib/layoutInspection'
import type { LayoutImage } from './LayoutPreview'
import Style from './Inspection.module.scss'

export interface InspectionPage {
  doc: Document
  image: LayoutImage
  platform: 'android' | 'harmony' | 'ios'
}
type Decision = 'pending' | 'confirmed' | 'ignored'
type Result = ReturnType<typeof inspectLayout>
type Review = {
  doc: Document
  report: Result
  selected: number
  decisions: Record<number, Decision>
}

export function useInspection(page: InspectionPage | undefined, locate: (element: Element) => void) {
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState<Review>()
  // Reopening a capture preserves the user's judgements separately from the
  // findings. Never carry either across a new tree, even on the same device.
  if (review && review.doc !== page?.doc) {
    setReview(undefined)
    setOpen(false)
  }
  const show = () => {
    if (!page) return
    if (!review) setReview({
      doc: page.doc, report: inspectLayout(page.doc, page.image), selected: 0, decisions: {},
    })
    setOpen(true)
  }
  return {
    button: <button type="button" data-layout-inspect="" aria-haspopup="dialog" aria-expanded={open}
      disabled={!page} onClick={show}>{t('inspectTitle')}</button>,
    dialog: open && page && review && page.doc === review.doc && (
      <InspectionDialog page={page} review={review} change={setReview} close={() => setOpen(false)} locate={locate} />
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

function findingLabel(kind: Finding['kind']) {
  return {
    overflow: t('inspectOverflow'), truncated: t('inspectTruncated'),
    overlap: t('inspectOverlap'), ellipsis: t('inspectEllipsis'),
    scroll: t('inspectScroll'), layer: t('inspectLayer'),
  }[kind]
}

function evidence(kind: Finding['kind']) {
  return {
    overflow: t('inspectOverflowBasis'), truncated: t('inspectTruncatedBasis'),
    overlap: t('inspectOverlapBasis'), ellipsis: t('inspectEllipsisBasis'),
    scroll: t('inspectScrollBasis'), layer: t('inspectLayerBasis'),
  }[kind]
}

const InspectionDialog = observer(function InspectionDialog({ page, review, change, close, locate }: {
  page: InspectionPage
  review: Review
  change: (next: Review) => void
  close: () => void
  locate: (element: Element) => void
}) {
  const { report: { findings, issue }, selected, decisions } = review
  const active = findings[selected]
  const { width, height, url } = page.image
  const count = Object.values(decisions).filter(d => d !== 'pending').length
  return (
    <Dialog size="wide" title={t('inspectTitle')} onDismiss={close} closeLabel={t('close')}
      footer={active && (
        <DialogFooter>
          <button type="button" data-tone="primary" data-inspect-locate="" onClick={() => {
            close()
            locate(active.element)
          }}>{t('inspectLocate')}</button>
        </DialogFooter>
      )}>
      <div data-inspection="" className={Style.content}>
        <p>{t('inspectGuidance')}</p>
        {issue ? <p role="alert">{inspectionIssue(issue)}</p> : !active ? (
          <p role="status">{t('inspectEmpty')}</p>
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
                {evidence(active.kind)}
              </figcaption>
            </figure>
            <section>
              <p role="status">{t('inspectCount', { count, total: findings.length })}</p>
              <ol>
                {findings.map(({ kind }, index) => (
                  <li key={index} data-inspect-kind={kind} data-active={selected === index}>
                    <button type="button" data-inspect-show="" aria-pressed={selected === index}
                      onClick={() => change({ ...review, selected: index })}>
                      {index + 1} · {findingLabel(kind)}
                    </button>
                    <select data-inspect-decision="" aria-label={t('inspectDecision', { index: index + 1 })}
                      value={decisions[index] ?? 'pending'} onChange={event => change({
                        ...review, selected: index,
                        decisions: { ...decisions, [index]: event.currentTarget.value as Decision },
                      })}>
                      <option value="pending">{t('inspectPending')}</option>
                      <option value="confirmed">{t('inspectConfirmed')}</option>
                      <option value="ignored">{t('inspectIgnored')}</option>
                    </select>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </div>
    </Dialog>
  )
})
