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
import HarmonyPerformance from './HarmonyPerformance'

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

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return rows.filter(row => (!onlyBundle || row.bundleName) &&
      [row.name, row.pid, row.user].some(field => String(field ?? '').toLowerCase().includes(needle)))
      .map(row => ({ ...row, identity: processIdentity(row) }))
  }, [rows, filter, onlyBundle])
  const selected = active && !failed ? visible.find(row => row.identity === selectedIdentity) : undefined
  const harmonySelection = scope?.platform === 'harmony' && scope.connectionGeneration === generation &&
    !store.toolDevice?.ambiguousIdentity && !store.toolDevice?.transientIdentity ? selected : undefined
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
        device={device} model={store.toolDevice.model} bundle={selected?.bundleName}
        target={scope?.connectionGeneration !== undefined && scope.androidUserId && selected?.uid && selected.pid ? {
          generation: scope.connectionGeneration, user: scope.androidUserId, uid: selected.uid,
          pid: Number(selected.pid), name: selected.name,
        } : undefined} />}
      {active && device && store.toolDevice?.platform === 'harmony' && <HarmonyPerformance
        key={harmonySelection?.identity} device={device} generation={generation} selected={harmonySelection} />}
      <div className={Style.table} aria-busy={reading}>
        <Grid selectable selectOnNavigate uniqueId="identity" columns={tableColumns.get()} data={visible} rowHeight={28}
          rowAccessibility={row => ({
            label: `${row.name}, PID ${row.pid}`, dataset: { processPid: String(row.pid) },
          })}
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
