// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { computed } from 'mobx'
import { useRef, useEffect, useState, useMemo } from 'react'
import type DataGrid from '@scrcpy-plus/ui-data-grid'
import Grid from '@scrcpy-plus/ui-data-grid/react'
import fileSize from '@scrcpy-plus/utilities/fileSize'
import { t } from 'common/util'
import type { AppOperationScope } from 'common/types'
import { useWindowResize } from 'share/renderer/lib/hooks'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import ConfirmDialog from '../workspace/ConfirmDialog'
import { useProcessSnapshot, type ProcessSnapshotRow } from './useProcessSnapshot'
import Style from './Process.module.scss'
import AndroidPerformance from './AndroidPerformance'

function column(id: string, title: string) {
  return { id, title, sortable: true }
}

const tableColumns = computed(() => [
  { ...column('name', t('processName')), weight: 30 },
  { ...column('%cpu', '% CPU'), comparator: (a: string, b: string) => (parseFloat(a) || 0) - (parseFloat(b) || 0) },
  column('time+', t('cpuTime')),
  { ...column('res', t('memory')), comparator: (a: string, b: string) => fileSize(a) - fileSize(b) },
  column('pid', 'PID'),
  column('user', t('user')),
])

function processIdentity(row: ProcessSnapshotRow) {
  return JSON.stringify([row.pid == null ? null : String(row.pid), row.name, row.bundleName, row.user ?? null, row.uid ?? null])
}

export default observer(function Process() {
  const { key, connectionGeneration } = store.toolDevice ?? {}
  return <ProcessPanel key={JSON.stringify([key, connectionGeneration])} device={key} generation={connectionGeneration} />
})

const ProcessPanel = observer(function ProcessPanel({ device, generation }: { device?: string; generation?: number }) {
  const active = store.panel === 'process'
  const { rows, scope, reading, failed, refresh, fail } = useProcessSnapshot(device, generation, store.toolDevice?.platform === 'android', active)
  const { onlyBundle } = store.process
  const [filter, setFilter] = useState('')
  const [selectedIdentity, setSelectedIdentity] = useState<string>()
  const [confirmation, setConfirmation] = useState<{ identity: string; bundle: string; scope: AppOperationScope }>()
  const [stopping, setStopping] = useState(false)
  const pendingStop = useRef<symbol>(undefined)
  const grid = useRef<DataGrid>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return rows.filter(row => (!onlyBundle || row.bundleName) &&
      [row.name, row.pid, row.user].some(field => String(field ?? '').toLowerCase().includes(needle)))
      .map(row => ({ ...row, identity: processIdentity(row) }))
  }, [rows, filter, onlyBundle])
  const selected = active && !failed ? visible.find(row => row.identity === selectedIdentity) : undefined
  const confirmed = active && !failed && confirmation && scope &&
    scope.connectionGeneration === confirmation.scope.connectionGeneration && scope.androidUserId === confirmation.scope.androidUserId &&
    rows.some(row => processIdentity(row) === confirmation.identity)
    ? confirmation : undefined

  useEffect(() => {
    if (!selected && selectedIdentity !== undefined) {
      grid.current?.clearSelection()
      setSelectedIdentity(undefined)
    }
    if (!confirmed && confirmation) setConfirmation(undefined)
  }, [selected, selectedIdentity, confirmed, confirmation])

  useEffect(() => {
    const host = surfaceRef.current!
    function labelRows() {
      host.querySelector('.ui-data-grid')?.setAttribute('tabindex', '-1')
      for (const el of host.querySelectorAll<HTMLElement & { dataGridNode?: { data: ProcessSnapshotRow } }>('.ui-data-grid-node')) {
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
    const ownsDevice = () => store.toolDevice?.key === device && store.toolDevice?.connectionGeneration === generation
    if (!device || !confirmed || pendingStop.current || !ownsDevice() || store.panel !== 'process') return
    const token = Symbol()
    pendingStop.current = token
    setStopping(true)
    const current = () => pendingStop.current === token && ownsDevice()
    try {
      await main.stopBundle(device, confirmed.bundle, confirmed.scope)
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
    <section className={Style.panel} inert={!!confirmed} aria-hidden={confirmed ? true : undefined}>
      <header>
        <h1>{t('process')}</h1>
        <p>{t('processDescription')}</p>
      </header>
      <div className={Style.tools}>
        <input type="search" value={filter} placeholder={t('processSearch')}
          aria-label={t('processSearch')} onChange={e => setFilter(e.currentTarget.value)} />
        <label>
          <input type="checkbox" checked={onlyBundle}
            onChange={async e => {
              try { await store.process.set('onlyBundle', e.currentTarget.checked) }
              catch { notify(t('settingsSaveFailed'), { icon: 'error' }) }
            }} />
          {t('onlyBundle')}
        </label>
        <span>{t('totalProcess', { total: visible.length })}</span>
        <div className={Style.commands}>
          <button type="button" disabled={reading || !device} onClick={() => void refresh()}>{t('refresh')}</button>
          <button type="button" disabled={!selected?.bundleName || selected.pid == null || stopping || !device}
            data-tone="danger" onClick={() => {
              if (selected?.bundleName && scope) setConfirmation({ identity: selected.identity, bundle: selected.bundleName, scope })
            }}>{t('stop')}</button>
        </div>
      </div>
      {failed && <p className={Style.alert} role="alert">{t('processLoadError')}</p>}
      {active && device && store.toolDevice?.platform === 'android' && <AndroidPerformance
        key={JSON.stringify([scope?.connectionGeneration, scope?.androidUserId])}
        device={device} bundle={selected?.bundleName}
        target={scope?.connectionGeneration !== undefined && scope.androidUserId && selected?.uid && selected.pid ? {
          generation: scope.connectionGeneration, user: scope.androidUserId, uid: selected.uid,
          pid: Number(selected.pid), name: selected.name,
        } : undefined} />}
      <div ref={surfaceRef} className={Style.table} onKeyDown={navigate} aria-busy={reading}>
        <Grid selectable uniqueId="identity" columns={tableColumns.get()} data={visible} rowHeight={28}
          onCreate={instance => { grid.current = instance; instance.fit() }}
          onDeselect={() => setSelectedIdentity(undefined)}
          onSelect={node => { if (!Array.isArray(node)) setSelectedIdentity(String(node.data.identity)) }} />
        {!failed && visible.length === 0 && <p className={Style.empty} role="status">{emptyLabel}</p>}
      </div>
      <footer>{t('processPollingHint')}</footer>
    </section>
    <ConfirmDialog visible={!!confirmed} title={t('stop')} confirmLabel={t('stop')}
      message={t('stopBundleConfirm', { name: confirmed?.bundle ?? '' })}
      onCancel={() => setConfirmation(undefined)} onConfirm={() => void stop()} />
  </>
})
