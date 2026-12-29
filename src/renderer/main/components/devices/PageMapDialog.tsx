// SPDX-License-Identifier: MIT
import { useId, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { ITarget } from 'common/types'
import type { Workflow } from 'common/automation/workflow'
import { parseProject } from 'common/automation/workflowProject'
import { platformName } from 'common/automation/workflowLabels'
import { pageConnection } from 'common/automation/pageMap'
import { maxSteps } from 'common/automation/workflow'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import type { Choice, usePageMap } from './usePageMap'
import { traceCount, traceLimit } from './pageGraph'
import { PagePaths } from './PagePaths'
import Style from './PageMap.module.scss'

interface Props {
  pages: ReturnType<typeof usePageMap>
  targets: ITarget[]
  name(key: string): string
  script: Workflow
  disabled: boolean
}

function choiceFor(target: ITarget | undefined, connection: string | undefined,
  app: string, source: Choice['source']): Choice | undefined {
  if (!target || !connection || !app) return
  const { platform, key: device } = target
  try {
    parseProject({ apps: { selected: { [platform]: app } } })
    return { source, grant: { app, device, connection, platform } }
  } catch { return }
}

const PageMapDialog = observer(function PageMapDialog({ pages, targets, name, script }: Props) {
  const { graphs, setGraphs, selected, arm } = pages
  const [setup, setSetup] = useState(!graphs.length)
  const [index, pick] = useState(graphs.length - 1)
  const [confirm, setConfirm] = useState(false)
  const [source, choose] = useState<Choice['source']>(selected?.source ?? (!script.steps.length &&
    targets.length === 1 && targets[0].platform !== 'ios' ? 'recording' : 'workflow'))
  const [connection, connect] = useState(selected?.grant.connection ??
    (targets[0] && pageConnection(targets, targets[0].key)))
  const [app, setApp] = useState(selected?.grant.app ?? '')
  const list = useId()
  const close = () => pages.show(false)
  const target = connection ? targets.find(d => pageConnection(targets, d.key) === connection) : undefined
  const manual = target && target.platform !== 'ios' && targets.length === 1 && script.steps.length < maxSteps
  const choice = (source === 'recording' ? !manual : !script.steps.length)
    ? undefined : choiceFor(target, connection, app.trim(), source)
  const graph = graphs[index]
  const full = traceCount(graphs) >= traceLimit
  const apps = new Set(Object.values(script.project?.apps ?? {}).map(row => target && row[target.platform]))
  return <Dialog size="wide" title={t('pageMapTitle')} onDismiss={close} footer={<DialogFooter>
    {setup && <button type="button" data-action="page-arm" data-tone="primary" disabled={!choice || full}
      onClick={() => choice && arm(choice)}>{t('pageMapArm')}</button>}
    <button type="button" data-action="page-close" onClick={close}>{t('close')}</button>
  </DialogFooter>}>
    <div className={Style.body} data-page-map="">
      <div className={Style.tools}>
        {graphs.length > 0 && <button type="button" data-action="page-mode" disabled={!setup && full}
          onClick={() => setSetup(!setup)}>{t(setup ? 'pageMapBrowse' : 'pageMapNew')}</button>}
        {selected && <button type="button" data-action="page-disarm"
          onClick={() => arm()}>{t('pageMapCancel')}</button>}
        {graphs.length > 0 && <button type="button" data-action="page-clear" className={Style.danger}
          onClick={() => setConfirm(true)}>{t('pageMapClear')}</button>}
      </div>
      {full && <p role="status">{t('pageMapFull', { count: traceLimit })}</p>}
      {setup ? <>
        <p>{t('pageMapIntro')}</p>
        <div className={Style.line}>
          <label>{t('pageMapDevice')}
            <select data-page-device="" value={target ? targets.indexOf(target) : -1}
              onChange={event => {
                const device = targets[Number(event.currentTarget.value)]
                connect(device && pageConnection(targets, device.key))
                setApp('')
                choose(!script.steps.length && device?.platform !== 'ios' && targets.length === 1 ? 'recording' : 'workflow')
              }}>
              {!target && <option value={-1}>—</option>}
              {targets.map((row, i) => <option key={i} value={i} disabled={!pageConnection(targets, row.key)}>
                {name(row.key)}
              </option>)}
            </select>
          </label>
          <label>{t('pageMapSource')}
            <select data-page-source="" value={source}
              onChange={e => choose(e.currentTarget.value === 'recording' ? 'recording' : 'workflow')}>
              <option value="workflow" disabled={!script.steps.length}>{t('pageMapNextRun')}</option>
              <option value="recording" disabled={!manual}>{t('pageMapNextRecord')}</option>
            </select>
          </label>
        </div>
        {!target && <p role="status">{t('pageMapTargets')}</p>}
        {!script.steps.length && <p>{t('pageMapNoSteps')}</p>}
        <div className={Style.line}>
          <label>{t('pageMapApp')}
            <input data-page-app="" value={app} list={list} maxLength={255} autoComplete="off" spellCheck={false}
              onChange={e => setApp(e.currentTarget.value)} />
          </label>
          <datalist id={list}>{[...apps].map(id => id && <option key={id} value={id} />)}</datalist>
        </div>
        <p>{t('pageMapAppHint')} {t('pageMapManual')}</p>
        <p>{t('pageMapScope')}</p>
      </> : graph && <>
        <div className={Style.line}>
          <label>{t('pageMapApp')}
            <select data-page-scope="" value={index} onChange={e => pick(Number(e.currentTarget.value))}>
              {graphs.map((item, i) => <option key={i} value={i}>{platformName(item.platform)} · {item.app}</option>)}
            </select>
          </label>
          <strong>{t('pageMapOverview', { pages: graph.nodes.length, paths: graph.traces.length })}</strong>
        </div>
        <PagePaths key={index} graph={graph} change={next => setGraphs(graphs.map(g => g === graph ? next : g))} />
      </>}
      <p>{t('pageMapPrivacy')}</p>
    </div>
    {confirm && <ConfirmDialog visible title={t('pageMapClear')} message={t('pageMapConfirm')}
      confirmLabel={t('pageMapClear')} onCancel={() => setConfirm(false)} onConfirm={() => {
        pages.clear()
        close()
      }} />}
  </Dialog>
})

export const PageMapButton = observer(function PageMapButton(props: Props) {
  const { pages, disabled, name } = props
  const { selected, graphs } = pages
  const count = traceCount(graphs)
  return <>
    <button type="button" data-action="flow-page-map" aria-haspopup="dialog" disabled={disabled}
      onClick={() => pages.show(true)}>
      {t(selected ? 'pageMapArmed' : 'pageMapTitle')}{count > 0 && ' · ' + count}
    </button>
    {selected && <small role="status" className={Style.armed}>{name(selected.grant.device)} · {selected.grant.app} · {
      t(selected.source === 'workflow' ? 'pageMapNextRun' : 'pageMapNextRecord')}</small>}
    {pages.open && !disabled && <PageMapDialog {...props} />}
  </>
})
