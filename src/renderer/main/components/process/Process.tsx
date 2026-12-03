// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { computed } from 'mobx'
import { useRef, useEffect, useState, useMemo } from 'react'
import type DataGrid from 'luna-data-grid'
import Grid from 'luna-data-grid/react'
import fileSize from 'licia/fileSize'
import { t } from 'common/util'
import { useWindowResize } from 'share/renderer/lib/hooks'
import store from '../../store'
import ConfirmDialog from '../workspace/ConfirmDialog'
import { useProcessSnapshot, type DeviceProcess } from './useProcessSnapshot'
import Style from './Process.module.scss'

function column(id: string, title: string) {
  return { id, title, sortable: true }
}

const tableColumns = computed(() => [
  { ...column('name', t('processName')), weight: 30 },
  column('%cpu', '% CPU'),
  column('time+', t('cpuTime')),
  { ...column('res', t('memory')), comparator: (a: string, b: string) => fileSize(a) - fileSize(b) },
  column('pid', 'PID'),
  column('user', t('user')),
])

export default observer(function Process() {
  const device = store.target?.key
  return <ProcessPanel key={device} device={device} />
})

const ProcessPanel = observer(function ProcessPanel({ device }: { device?: string }) {
  const active = store.panel === 'process'
  const { rows, reading, failed, refresh, fail } = useProcessSnapshot(device, store.target?.platform === 'android', active)
  const { onlyBundle } = store.process
  const [filter, setFilter] = useState('')
  const [selectedPid, setSelectedPid] = useState<string>()
  const [confirmation, setConfirmation] = useState<string>()
  const [stopping, setStopping] = useState(false)
  const pendingStop = useRef<symbol>(undefined)
  const grid = useRef<DataGrid>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return rows.filter(row => (!onlyBundle || row.bundleName) &&
      [row.name, row.pid, row.user].some(field => String(field ?? '').toLowerCase().includes(needle)))
  }, [rows, filter, onlyBundle])
  const selected = visible.find(row => String(row.pid) === selectedPid)

  useEffect(() => {
    const host = surfaceRef.current!
    function labelRows() {
      host.querySelector('.luna-data-grid')?.setAttribute('tabindex', '-1')
      for (const el of host.querySelectorAll<HTMLElement & { dataGridNode?: { data: DeviceProcess } }>('.luna-data-grid-node')) {
        const row = el.dataGridNode?.data
        if (row) {
          el.tabIndex = 0
          el.dataset.processPid = String(row.pid)
          el.setAttribute('aria-label', `${row.name}, PID ${row.pid}`)
        }
      }
    }
    const changes = new window.MutationObserver(labelRows)
    changes.observe(host, { childList: true, subtree: true })
    labelRows()
    return () => changes.disconnect()
  }, [])

  useWindowResize(() => grid.current?.fit())
  useEffect(() => { if (active) grid.current?.fit() }, [active])
  useEffect(() => () => { pendingStop.current = undefined }, [])

  async function stop() {
    setConfirmation(undefined)
    if (!device || !confirmation || pendingStop.current || store.target?.key !== device) return
    const token = Symbol()
    pendingStop.current = token
    setStopping(true)
    const current = () => pendingStop.current === token && store.target?.key === device
    try {
      await main.stopBundle(device, confirmation)
      if (current()) await refresh()
    } catch {
      if (current()) fail()
    } finally {
      if (current()) {
        pendingStop.current = undefined
        setStopping(false)
      }
    }
  }

  const emptyLabel = !device ? t('targetNotConnected')
    : reading ? t('processLoading')
    : filter || onlyBundle ? t('processNoResults') : t('processEmpty')

  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-process-pid]')
    if (!item) return
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault()
        item.click()
        break
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-process-pid]'))
        const index = items.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1)
        const dest = items[index]
        dest?.focus()
        dest?.click()
        dest?.scrollIntoView?.({ block: 'nearest' })
        break
      }
    }
  }

  return <>
    <section className={Style.panel} inert={!!confirmation} aria-hidden={confirmation ? true : undefined}>
      <header>
        <h1>{t('process')}</h1>
        <p>{t('processDescription')}</p>
      </header>
      <div className={Style.tools}>
        <input type="search" value={filter} placeholder={t('processSearch')}
          aria-label={t('processSearch')} onChange={e => setFilter(e.currentTarget.value)} />
        <label>
          <input type="checkbox" checked={onlyBundle}
            onChange={e => store.process.set('onlyBundle', e.currentTarget.checked)} />
          {t('onlyBundle')}
        </label>
        <span>{t('totalProcess', { total: visible.length })}</span>
        <div className={Style.commands}>
          <button type="button" disabled={reading || !device} onClick={() => void refresh()}>{t('refresh')}</button>
          <button type="button" disabled={!selected?.bundleName || stopping || !device}
            data-tone="danger" onClick={() => setConfirmation(selected?.bundleName)}>{t('stop')}</button>
        </div>
      </div>
      {failed && <p className={Style.alert} role="alert">{t('processLoadError')}</p>}
      <div ref={surfaceRef} className={Style.table} onKeyDown={navigate} aria-busy={reading}>
        <Grid selectable uniqueId="pid" columns={tableColumns.get()} data={visible} rowHeight={28}
          onCreate={instance => { grid.current = instance; instance.fit() }}
          onDeselect={() => setSelectedPid(undefined)}
          onSelect={node => { if (!Array.isArray(node)) setSelectedPid(String(node.data.pid)) }} />
        {!failed && visible.length === 0 && <p className={Style.empty} role="status">{emptyLabel}</p>}
      </div>
      <footer>{t('processPollingHint')}</footer>
    </section>
    <ConfirmDialog visible={!!confirmation} title={t('stop')} confirmLabel={t('stop')}
      message={t('stopBundleConfirm', { name: confirmation ?? '' })}
      onCancel={() => setConfirmation(undefined)} onConfirm={() => void stop()} />
  </>
})
