// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react'
import { t } from 'common/util'
import { actionNames } from 'common/automation/workflowLabels'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { mergePages, observations, renamePage, splitPage, type Edge, type PageGraph,
  type PageNode, type Path, type Visit } from './pageGraph'
import Style from './PageMap.module.scss'

function label(node: PageNode) {
  return node.name ? node.name + ' · ' + node.id : t('pageMapPage', { id: node.id })
}

function origin(trace: Path, order: number) {
  if (trace.source === 'recording') return t('pageMapRecording', { id: order + 1 })
  return trace.retryOf === undefined ? t('pageMapRun', { id: trace.runId! })
    : t('pageMapRetry', { id: trace.runId!, source: trace.retryOf })
}

function outcome(event: Edge) {
  return {
    recorded: t('pageMapRecorded'), failed: t('flowFailed'), cancelled: t('flowCancelled'),
    skipped: t('pageMapSkipped'), ok: t('flowExecuted'),
  }[event.state]
}

interface Selection {
  graph: PageGraph
  change: (graph: PageGraph) => void
  select: (id: number) => void
}

function PageEditor({ graph, change, select, node, locate }: Selection & {
  node: PageNode; locate: (order: number, index: number) => void
}) {
  const [name, setName] = useState(node.name ?? '')
  const [destination, setDestination] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [checked, check] = useState(new Set<Visit>())
  const visits = observations(graph, node.id)
  const target = graph.nodes.find(other => other.id === destination)
  const actions = actionNames()
  return <section className={Style.editor} data-page-editor={node.id}>
    {node.review && <p role="status">{t('pageMapReview')}</p>}
    <div className={Style.line}>
      <label>{t('pageMapName')}
        <input data-page-name="" maxLength={60} autoComplete="off" value={name}
          placeholder={label(node)} onChange={e => setName(e.currentTarget.value)} />
      </label>
      <button type="button" data-action="page-rename" disabled={!name.trim() || /\p{C}/u.test(name) || node.name === name.trim()}
        onClick={() => change(renamePage(graph, node.id, name))}>{t('pageMapRename')}</button>
    </div>
    {graph.nodes.length > 1 && <div className={Style.line}>
      <label>{t('pageMapMergeInto')}
        <select data-page-merge="" value={destination} onChange={e => setDestination(Number(e.currentTarget.value))}>
          <option value={0}>—</option>
          {graph.nodes.filter(other => other.id !== node.id).map(other =>
            <option key={other.id} value={other.id}>{label(other)}</option>)}
        </select>
      </label>
      <button type="button" data-action="page-merge" disabled={!target} onClick={() => setConfirm(true)}>
        {t('pageMapMerge')}
      </button>
    </div>}
    <h3>{t('pageMapSteps')} · {visits.length}</h3>
    {visits.length > 1 && <p>{t('pageMapSplitHint')}</p>}
    <ul className={Style.sources}>
      {visits.map(({ visit, order, trace, event, side }) => <li key={order + '-' + event.index + side}>
        <label>
          {visits.length > 1 && <input type="checkbox" checked={checked.has(visit)}
            data-page-split={order + '-' + event.index + '-' + side} onChange={e => {
              const next = new Set(checked)
              if (e.currentTarget.checked) next.add(visit)
              else next.delete(visit)
              check(next)
            }} />}
          <span>{origin(trace, order)} · {t('pageMapVersion', { version: trace.version.slice(0, 10) })}<br />
            {t('pageMapStep', { index: event.index })} · {actions[event.action]} · {t(side === 'before' ? 'pageMapBefore' : 'pageMapAfter')}
          </span>
        </label>
        <button type="button" data-page-locate={order + '-' + event.index}
          onClick={() => locate(order, event.index)}>{t('pageMapPath')} ↗</button>
      </li>)}
    </ul>
    {visits.length > 1 && <button type="button" data-action="page-split"
      disabled={!checked.size || checked.size === visits.length} onClick={() => {
        change(splitPage(graph, node.id, checked))
        select(graph.next)
      }}>{t('pageMapSplit')}</button>}
    {confirm && target && <ConfirmDialog visible title={t('pageMapMerge')}
      message={t('pageMapMergeConfirm', { from: label(node), to: label(target) })}
      confirmLabel={t('pageMapMerge')} onCancel={() => setConfirm(false)}
      onConfirm={() => {
        change(mergePages(graph, node.id, target.id))
        select(target.id)
      }} />}
  </section>
}

export function PagePaths({ graph, change }: Omit<Selection, 'select'>) {
  const [chosen, select] = useState<number>()
  const [order, setOrder] = useState(graph.traces.length - 1)
  const [location, setLocation] = useState<number>()
  const list = useRef<HTMLOListElement>(null)
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const node = nodes.get(chosen ?? 0) ?? graph.nodes[0]
  const trace = graph.traces[order]
  const seen = new Set<number>()
  const actions = actionNames()
  function locate(path: number, index: number) {
    setOrder(path)
    setLocation(index)
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>('[data-page-step="' + index + '"]')
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }
  function point(sample: Edge['before']) {
    if (sample && 'node' in sample) return <button type="button" aria-pressed={node?.id === sample.node}
      data-page-node={sample.node} onClick={() => select(sample.node)}>{label(nodes.get(sample.node)!)}</button>
    return <span className={Style.gap}>{sample ? {
      outside: t('pageMapOutside'), changed: t('pageMapChanged'), incomplete: t('pageMapIncomplete'),
      unavailable: t('pageMapMissing'),
    }[sample.missing] : t('pageMapMissing')}</span>
  }
  return <>
    <div className={Style.line}>
      <label>{t('pageMapPath')}
        <select data-page-path="" value={order}
          onChange={e => { setLocation(undefined); setOrder(Number(e.currentTarget.value)) }}>
          {graph.traces.map((row, i) => <option key={i} value={i}>{origin(row, i)}</option>)}
        </select>
      </label>
      {node && <label>{t('pageMapChoose')}
        <select data-page-current="" value={node.id} onChange={e => select(Number(e.currentTarget.value))}>
          {graph.nodes.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
        </select>
      </label>}
    </div>
    <details className={Style.version}><summary>{t('pageMapVersion', { version: trace.version.slice(0, 10) })}</summary>
      <code>{trace.version}</code>
    </details>
    {!node && <p role="status">{t('pageMapEmpty')}</p>}
    <ol ref={list} className={Style.path} aria-label={t('pageMapPath')}>
      {trace.events.map(event => {
        const from = event.before && 'node' in event.before && event.before.node
        const to = event.after && 'node' in event.after && event.after.node
        const loop = from && from === to
        const back = from && to && !loop && seen.has(to)
        if (from) seen.add(from)
        if (to) seen.add(to)
        return <li key={event.index} data-page-step={event.index} tabIndex={-1}
          data-current={location === event.index} data-state={event.state}>
          {point(event.before)}
          <div>
            <strong>{event.index} · {actions[event.action]}</strong>
            <span>{outcome(event)}</span>
            {from && to && <span className={Style.direction}>
              {loop ? '↻ ' + t('pageMapLoop') : back ? '→ ' + t('pageMapReturn') : '→'}
            </span>}
          </div>
          {point(event.after)}
        </li>
      })}
    </ol>
    {node && <PageEditor key={node.id} graph={graph} change={change} select={select} node={node} locate={locate} />}
  </>
}
