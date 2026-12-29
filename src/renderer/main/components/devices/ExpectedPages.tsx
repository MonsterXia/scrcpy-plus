// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react'
import { t } from 'common/util'
import type { PageGraph, PageNode } from './pageGraph'
import { addExpected, setExpected, type pageCoverage, type PageTally } from './pageCoverage'
import Style from './PageMap.module.scss'

export function label(node: PageNode) {
  return node.name ? node.name + ' · ' + node.id : t('pageMapPage', { id: node.id })
}

export function PageStatus({ row }: { row: PageTally }) {
  return <span className={Style.state}>
    <span>{t(row.checks ? 'pageRangeVerified' : row.visits ? 'pageRangeVisited' : 'pageRangeEmpty')}</span>
    {row.failures > 0 && <strong className={Style.danger}>{t('pageRangeFailed')}</strong>}
  </span>
}

interface Props {
  graph: PageGraph
  change: (next: PageGraph) => void
  coverage: ReturnType<typeof pageCoverage>
  inspect: (id: number) => void
}

export function ExpectedPages({ graph, change, coverage, inspect }: Props) {
  const [name, setName] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const next = addExpected(graph, name)
  const invalid = !!name.trim() && next === graph
  const totals = coverage?.totals
  return <details className={Style.expected} data-page-range="">
    <summary>
      <span aria-live="polite" data-page-summary="">
        {coverage ? t('pageRangeSummary', coverage.range) : t('pageRangeSet')}
      </span>
    </summary>
    <div className={Style.controls}>
      <p>{t('pageRangeHelp')}</p>
      {coverage && <p>{t('pageRangeScope')}</p>}
      <ul className={Style.choices}>
        {graph.nodes.map(node => {
          const row = node.expected && coverage?.pages.get(node.id)
          const title = label(node)
          const action = t(row && !row.visits ? 'pageRangeEdit' : 'pageMapSteps')
          return <li key={node.id} data-page-entry={node.id}>
            <label>
              <input type="checkbox" checked={!!node.expected} data-page-expected={node.id}
                aria-label={t('pageRangeCheck', { name: title })}
                onChange={e => {
                  const expected = e.currentTarget.checked
                  change(setExpected(graph, node.id, expected))
                  if (!expected && row && !row.visits) field.current?.focus()
                }} />
              <span>{title}</span>
            </label>
            {row && <PageStatus row={row} />}
            <button type="button" data-page-inspect={node.id} aria-label={action + ' · ' + title}
              onClick={() => inspect(node.id)}>{action} ↗</button>
          </li>
        })}
      </ul>
      <div className={Style.line}>
        <label>{t('pageRangePlaceholder')}
          <input ref={field} data-page-placeholder="" autoComplete="off" value={name} maxLength={60}
            aria-invalid={invalid} onChange={e => setName(e.currentTarget.value)} />
        </label>
        <button type="button" data-action="page-expect" disabled={next === graph}
          onClick={() => { change(next); setName('') }}>{t('pageRangeAdd')}</button>
      </div>
      {invalid && <p role="status">{t('pageRangeInvalid')}</p>}
      {totals && <details data-page-totals="">
        <summary>{t('pageRangeCounts')}</summary>
        <div className={Style.counts}>
          <span>{t('pageRangeVisits', totals)}</span>
          <span>{t('pageRangeActions', totals)}</span>
          <span>{t('pageRangeAssertions', totals)}</span>
          <p>{t('pageRangeAttribution')}</p>
        </div>
      </details>}
    </div>
  </details>
}
