// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../../common/i18n'
import { isDev } from '../../../common/util'
import ToolConfirm from '../../tool-window/ToolConfirm'
import store from '../store'
import type { DesktopProcess } from '../../../common/types'
import style from './Toolbar.module.scss'

function stillSelected(row: DesktopProcess | null) {
  const selected = store.process
  return !store.error && !!row && row.managed !== false && selected?.pid === row.pid && selected.creationTime === row.creationTime &&
    selected.webContentsId === row.webContentsId && selected.type === row.type &&
    selected.managed !== false && store.processes.some(item => item.pid === row.pid &&
      item.creationTime === row.creationTime && item.managed !== false)
}

export default observer(function Toolbar() {
  const [target, setTarget] = useState<DesktopProcess | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  const running = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function perform(operation: () => unknown) {
    if (running.current) return
    running.current = true
    setFailed(false)
    setBusy(true)
    try { await operation() } catch {
      if (mounted.current) setFailed(true)
    } finally {
      running.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const row = store.process
  const valid = stillSelected(row)
  const inspectable = row && valid && ((row.webContentsId ?? 0) > 0 || (row.type === 'Browser' && isDev()))
  const targetValid = stillSelected(target)
  // A disappearing or replaced row cannot become actionable again in this dialog.
  useEffect(() => {
    if (target && !targetValid && target.managed !== false) setTarget({ ...target, managed: false })
  }, [target, targetValid])

  return <>
    <div className={style.toolbar} inert={target ? true : undefined}>
      <input type="search" value={store.filter} aria-label={t('filter')} placeholder={t('filter')}
        onChange={event => store.setFilter(event.currentTarget.value)} />
      <span className={style.count}>{t('totalProcess', { total: store.processes.length })}</span>
      <button type="button" disabled={!inspectable || busy} onClick={() => {
        if (!row || !stillSelected(row)) return
        void perform(() => row.webContentsId ? main.openDevtools(row.webContentsId) : main.debugMainProcess())
      }}>{t('inspect')}</button>
      <button type="button" className={style.stop} disabled={!valid || busy}
        onClick={() => setTarget(row)}>{t('stop')}</button>
      <button type="button" disabled={store.loading || busy} onClick={() => {
        setFailed(false)
        void store.refresh()
      }}>{t('refresh')}</button>
    </div>
    {failed && <div role="alert" className={style.error}>{t('toolProcessActionError')}</div>}
    <ToolConfirm visible={!!target} title={t('stop')} confirmLabel={t('stop')}
      message={target && targetValid ? t('killProcessConfirm', { name: target.name }) : t('toolProcessUnavailable')}
      onCancel={() => setTarget(null)}
      onConfirm={() => {
        setTarget(null)
        if (!target || target.managed === false || !stillSelected(target)) return
        void perform(async () => {
          // Older IPC clients supply only the PID. The optional timestamp binds
          // this confirmation to the creation time in the displayed snapshot.
          await main.killProcess(target.pid, target.creationTime)
          if (mounted.current) await store.refresh()
        })
      }} />
  </>
})
