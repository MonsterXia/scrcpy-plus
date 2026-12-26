// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { ComparisonFrame } from 'common/automation/frames'
import type { MirrorSession } from 'common/types'
import { t } from 'common/util'
import { ComparisonViewport, Overlay, type Picture } from './ComparisonViewport'
import { ComparisonExport } from './ComparisonExport'
import { whole, type View } from './comparisonGeometry'
import Style from './CompareScreens.module.scss'

type Shot = { status: 'pending' } | ComparisonFrame
export interface Column {
  session: MirrorSession
  shot: Shot
  attempt: number
}

function platform({ platform }: MirrorSession) {
  return platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS'
}

function Reader({ session, update }: { session: MirrorSession; update: (shot: Shot) => void }) {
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

const Results = observer(function Results({ selected, close }: { selected: MirrorSession[]; close: () => void }) {
  const [columns, setColumns] = useState<Column[]>(() => selected.map(session =>
    ({ session, attempt: 0, shot: { status: 'pending' } })))
  const [linked, setLinked] = useState(true)
  const [views, setViews] = useState(() => selected.map(() => whole))
  const [exporting, setExporting] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const pictures = columns.filter((c): c is Picture => c.shot.status === 'captured')
  const move = (index: number, view: View) =>
    setViews(previous => previous.map((old, i) => linked || i === index ? view : old))
  const failed = (id: string) => change(selected.findIndex(item => item.id === id), { status: 'unavailable' })
  const change = (index: number, shot: Shot) => setColumns(current => current.map((column, i) =>
    i !== index ? column : { ...column, shot, attempt: column.attempt + Number(shot.status === 'pending') }))

  return <Dialog title={t('comparePages')} size="wide" closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    {exporting && <ComparisonExport columns={columns} close={() => setExporting(false)} />}
    <p className={Style.hint}>{t('comparePrivacy')}</p>
    {overlay ? <Overlay pictures={pictures} failed={failed} exit={() => setOverlay(false)} /> : <>
    <div className={Style.tools}>
      <label><input type="checkbox" checked={linked} onChange={e => {
        setLinked(e.target.checked)
        if (e.target.checked) setViews(views.map(() => views[columns.indexOf(pictures[0])] ?? whole))
      }} />{t('compareLink')}</label>
      <button type="button" onClick={() => setViews(views.map(() => whole))}>{t('compareFit')}</button>
      <button type="button" disabled={pictures.length < 2 || columns.some(c => c.shot.status === 'pending')}
        onClick={() => setOverlay(true)}>{t('compareOverlay')}</button>
      <button type="button" disabled={columns.some(c => c.shot.status === 'pending') || !pictures.length}
        onClick={() => setExporting(true)}>{t('sheetTitle')}</button>
    </div>
    <div className={Style.grid}>
      {columns.map(({ session, shot, attempt }, i) => <section key={session.id} data-comparison={session.deviceKey}
        data-result={shot.status} className={Style.column}>
        <strong>{session.name}</strong>
        <small>{platform(session)}</small>
        <div className={Style.frame} aria-live="polite">
          {shot.status === 'captured' ?
            <ComparisonViewport layers={[{ session, shot, attempt }]} view={views[i]}
              change={view => move(i, view)} failed={failed} /> :
            shot.status === 'pending' ? <>
              <Reader key={attempt} session={session} update={shot => change(i, shot)} />
              {t('comparePending')}
            </> : <div>
              <p>{t(shot.status === 'timeout' ? 'compareTimeout' :
                shot.status === 'disconnected' ? 'compareGone' : 'compareFailed')}</p>
              <button type="button" onClick={() => change(i, { status: 'pending' })}>{t('plusRetry')}</button>
            </div>}
        </div>
        {shot.status === 'captured' && <small>
          {t('compareTime', { time: new Date(shot.metadata.capturedAt).toLocaleTimeString() })}
          <br />{shot.metadata.width} × {shot.metadata.height}
        </small>}
      </section>)}
    </div>
    </>}
  </Dialog>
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
