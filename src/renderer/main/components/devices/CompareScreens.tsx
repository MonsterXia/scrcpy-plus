// SPDX-License-Identifier: MIT
import { useEffect, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import type { MirrorSession } from 'common/types'
import { t } from 'common/util'
import { ComparisonGallery } from './ComparisonViewport'
import { ComparisonExport } from './ComparisonExport'
import Style from './CompareScreens.module.scss'

type Stored = WorkflowCheckpoint['frames'][number]['shot']
type Shot = { status: 'pending' } | Stored
export interface Column {
  session: Pick<MirrorSession, 'id' | 'deviceKey' | 'name' | 'platform'>
  shot: Shot
  attempt: number
}

function platform({ platform }: Column['session']) {
  return platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS'
}

function Reader({ session, update }: { session: Column['session']; update: (shot: Shot) => void }) {
  useEffect(() => {
    let active = true, done = false
    const requestId = crypto.randomUUID()
    void main.compareMirror({ command: 'capture', deviceKey: session.deviceKey, mirrorId: session.id, requestId })
      .catch(() => ({ status: 'unavailable' } as const))
      .then(shot => {
        done = true
        if (active) update(shot)
      })
    return () => {
      active = false
      if (!done) void main.compareMirror({ command: 'cancel', requestId }).catch(() => {})
    }
  }, [session])
  return null
}

interface ComparisonProps {
  selected: Column['session'][]
  checkpoint?: { index: number; shots: Stored[]; picker?: ReactNode }
}

export const Results = observer(function Results({ selected, close, checkpoint }: ComparisonProps & {
  close: () => void
}) {
  return <Dialog title={t('comparePages')} size="wide" closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    {checkpoint?.picker && <div className={Style.tools}>{checkpoint.picker}</div>}
    <p className={Style.hint}>{checkpoint ? t('checkpointHint', { index: checkpoint.index }) : t('comparePrivacy')}</p>
    <Comparison key={checkpoint?.index} selected={selected} checkpoint={checkpoint} />
  </Dialog>
})

const Comparison = observer(function Comparison({ selected, checkpoint }: ComparisonProps) {
  const [columns, setColumns] = useState<Column[]>(() => selected.map((session, i) =>
    ({ session, attempt: 0, shot: checkpoint ? checkpoint.shots[i] : { status: 'pending' } })))
  const [exporting, setExporting] = useState(false)
  const canExport = columns.length >= 2 && !columns.some(c => c.shot.status === 'pending') &&
    columns.some(c => c.shot.status === 'captured')
  const failed = (id: string) => change(selected.findIndex(item => item.id === id), { status: 'unavailable' })
  const change = (index: number, shot: Shot) => setColumns(current => current.map((column, i) =>
    i !== index ? column : { ...column, shot, attempt: column.attempt + Number(shot.status === 'pending') }))

  return <>
    {exporting && <ComparisonExport columns={columns} close={() => setExporting(false)} />}
    <ComparisonGallery failed={failed} action={
      <button type="button" disabled={!canExport} onClick={() => setExporting(true)}>{t('sheetTitle')}</button>
    } panes={columns.map(({ session, shot, attempt }, i) => ({
      id: session.id, name: session.name, deviceKey: session.deviceKey, platform: platform(session), status: shot.status,
      shot: shot.status === 'captured' ? shot : undefined,
      details: shot.status === 'captured' && <small>
        {t('compareTime', { time: new Date(shot.metadata.capturedAt).toLocaleTimeString() })}
        <br />{shot.metadata.width} × {shot.metadata.height}
      </small>,
      fallback: shot.status === 'pending' ? <>
        <Reader key={attempt} session={session} update={shot => change(i, shot)} />
        {t('comparePending')}
      </> : shot.status !== 'captured' && <div>
        <p>{t(shot.status === 'timeout' ? 'compareTimeout' :
          shot.status === 'disconnected' ? 'compareGone' :
          shot.status === 'failed' ? 'checkpointFailed' :
          shot.status === 'cancelled' ? 'flowCancelled' :
          shot.status === 'missed' ? 'checkpointMissed' :
          shot.status === 'platform' ? 'checkpointPlatform' :
          'reason' in shot && shot.reason === 'limit' ? 'checkpointLimit' :
          'reason' in shot && shot.reason === 'generation' ? 'anchorGeneration' :
          checkpoint ? 'checkpointUnavailable' : 'compareFailed')}</p>
        {!checkpoint && <button type="button" onClick={() => change(i, { status: 'pending' })}>{t('plusRetry')}</button>}
      </div>,
    }))} />
  </>
})

const Picker = observer(function Picker({ sessions, close }: { sessions: MirrorSession[]; close: () => void }) {
  const [order, setOrder] = useState<string[]>([])
  const [selected, setSelected] = useState<MirrorSession[]>()
  if (selected) return <Results selected={selected} close={close} />
  const current = order.flatMap(id => sessions.filter(item => item.id === id))
  const ids = current.map(item => item.id)
  return <Dialog title={t('comparePages')} closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" disabled={ids.length < 2}
        onClick={() => setSelected(current)}>{t('compareCapture')}</button>
      <button type="button" onClick={close}>{t('cancel')}</button>
    </DialogFooter>}>
    <p className={Style.hint}>{t('compareChoose')}</p>
    {sessions.map(session => {
      const index = ids.indexOf(session.id)
      return <label key={session.id} className={Style.choice}>
        <input type="checkbox" checked={index >= 0} disabled={index < 0 && ids.length >= 3}
          onChange={() => setOrder(index < 0 ? [...ids, session.id] : ids.filter(id => id !== session.id))} />
        <span>{session.name}<small>{platform(session)}</small></span>
        {index >= 0 && <b>{index + 1}</b>}
      </label>
    })}
  </Dialog>
})

export default observer(function CompareScreens({ sessions, disabled }: { sessions: MirrorSession[]; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const running = sessions.filter(item => item.state === 'running').map(session => {
    const peers = sessions.filter(item => item.platform === session.platform && item.name === session.name)
    return peers.length > 1 ? { ...session, name: '#' + (peers.indexOf(session) + 1) + ' · ' + session.name } : session
  })
  return <>
    <button type="button" data-action="compare" disabled={disabled || running.length < 2}
      onClick={() => setOpen(true)}>{t('comparePages')}</button>
    {open && <Picker sessions={running} close={() => setOpen(false)} />}
  </>
})
