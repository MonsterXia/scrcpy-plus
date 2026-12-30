// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { DisplayArea, DisplayRequest, DisplayState, MirrorDisplay } from 'common/mirrorDisplays'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './DeviceGroups.module.scss'
import MapStyle from './MirrorDisplays.module.scss'

export default observer(function MirrorDisplays({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return <>
    <button type="button" ref={opener} data-action="mirror-displays" disabled={disabled}
      onClick={() => setOpen(true)}>{t('mirrorDisplays')}</button>
    {open && <DisplayPicker close={() => setOpen(false)} restore={() => opener.current?.focus()} />}
  </>
})

function message(result: DisplayState['result']) {
  switch (result) {
    case 'moved': return t('mirrorDisplayMoved')
    case 'saved': return t('mirrorDisplaySaved')
    case 'cleared': return t('mirrorDisplayCleared')
    case 'changed': return t('mirrorDisplayChanged')
    case 'saveFailed': return t('mirrorDisplaySaveFailed')
    case 'moveFailed': return t('mirrorDisplayMoveFailed')
  }
}

function Position({ displays, selected, bounds }: { displays: MirrorDisplay[]; selected: number; bounds: DisplayArea }) {
  const x = Math.min(...displays.map(d => d.area.x))
  const y = Math.min(...displays.map(d => d.area.y))
  const width = Math.max(...displays.map(d => d.area.x + d.area.width)) - x
  const height = Math.max(...displays.map(d => d.area.y + d.area.height)) - y
  return <svg className={MapStyle.map} aria-hidden="true" viewBox={[x, y, width, height].join(' ')}>
    {displays.map((d, i) => <rect key={d.id} {...d.area} data-selected={i === selected}
      vectorEffect="non-scaling-stroke" />)}
    <rect {...bounds} className={MapStyle.window} />
  </svg>
}

const DisplayPicker = observer(function DisplayPicker({ close, restore }: { close(): void; restore(): void }) {
  const [state, setState] = useState<DisplayState>()
  const [windowId, selectWindow] = useState<number>()
  const [displayId, selectDisplay] = useState<number>()
  const [remember, setRemember] = useState(true)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const notice = useRef<HTMLParagraphElement>(null)
  const sequence = useRef(0)
  async function request(change: DisplayRequest) {
    const generation = ++sequence.current
    setPending(true)
    try {
      const data = await main.mirrorDisplays(change)
      if (sequence.current !== generation) return
      setState(data)
      setFailed(false)
      selectDisplay(undefined)
      selectWindow(previous => data.windows.some(w => w.id === previous) ? previous : data.windows[0]?.id)
    } catch {
      if (sequence.current === generation) { setState(undefined); setFailed(true) }
    } finally {
      if (sequence.current === generation) setPending(false)
    }
  }
  useEffect(() => {
    void request({ action: 'read' })
    return () => { ++sequence.current }
  }, [])
  const row = state?.windows.find(item => item.id === windowId)
  const index = state?.displays.findIndex(d => d.id === (displayId ?? row?.current)) ?? -1
  const display = state?.displays[index]
  const bounds = row?.previews[index]
  const saved = state?.displays.findIndex(d => d.id === row?.saved?.id && d.label === row.saved.label) ?? -1
  const report = message(state?.result)
  useEffect(() => { notice.current?.scrollIntoView?.({ block: 'nearest' }) }, [state?.token])
  const changing = pending || !state || !row
  const save = !!row?.persistent && remember
  return <Dialog title={t('mirrorDisplayHeading')} onDismiss={close} closeLabel={t('close')} restoreFocus={restore}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" data-display-move="" disabled={changing || row.locked || !display}
        onClick={() => state && row && display && void request({ action: 'move', token: state.token,
          window: row.id, display: display.id, remember: save })}>{t(save ? 'mirrorDisplayAssign' : 'mirrorDisplayMove')}</button>
      <button type="button" onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.content}>
      {row && state && <>
        <label>{t('mirrorDisplayWindow')}
          <select data-display-window="" disabled={pending} value={row.id} onChange={event => {
            selectWindow(Number(event.currentTarget.value))
            selectDisplay(undefined)
            setRemember(true)
            setState({ ...state, result: undefined })
          }}>
            {state.windows.map(item => <option key={item.id} value={item.id}>
              {item.merged ? t('plusLayoutMerged') + ' · ' : ''}{item.names.join(' + ')} · #{item.id}
            </option>)}
          </select>
        </label>
        <label>{t('mirrorDisplayTarget')}
          <select data-display-target="" disabled={pending || row.locked} value={display?.id ?? ''}
            onChange={event => { selectDisplay(Number(event.currentTarget.value)); setState({ ...state, result: undefined }) }}>
            {state.displays.map((d, i) => <option key={d.id} value={d.id}>
              {i + 1} · {d.label} {d.area.width} × {d.area.height} · {Math.round(d.scale * 100)}%
              {d.primary ? ' · ' + t('mirrorDisplayPrimary') : ''}{d.id === row.current ? ' · ' + t('mirrorDisplayCurrent') : ''}
            </option>)}
          </select>
        </label>
        {row.locked ? <p>{t('mirrorDisplayLocked')}</p> : bounds && <div className={MapStyle.preview}>
          <Position displays={state.displays} selected={index} bounds={bounds} />
          <p data-display-preview="">{t('mirrorDisplayPosition', { ...bounds })}</p>
        </div>}
        {row.persistent ? <label className={MapStyle.check}>
          <input type="checkbox" disabled={pending || row.locked} checked={remember} onChange={e => setRemember(e.currentTarget.checked)} />
          {t(row.merged ? 'mirrorDisplayRememberSet' : 'mirrorDisplayRemember')}
        </label> : <p>{t('mirrorDisplayTemporary')}</p>}
        {row.saved && <p>{saved < 0 ? t('mirrorDisplayMissing') : t('mirrorDisplayExisting', { number: saved + 1 })}</p>}
      </>}
      {state && !row && <p>{t('plusNoSessions')}</p>}
      <div className={Style.tools}>
        <button type="button" disabled={pending} onClick={() => void request({ action: 'read' })}>{t('refresh')}</button>
        {state && row?.saved && <button type="button" data-display-clear="" disabled={pending}
          onClick={() => void request({ action: 'clear', window: row.id, token: state.token })}>{t('mirrorDisplayForget')}</button>}
      </div>
      {failed && <p role="alert">{t('mirrorDisplayFailed')}</p>}
      {report && <p ref={notice} role={['saved', 'cleared', 'moved'].includes(state?.result ?? '') ? 'status' : 'alert'}>{report}</p>}
    </div>
  </Dialog>
})
