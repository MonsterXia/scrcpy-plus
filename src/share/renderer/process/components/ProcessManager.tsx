// SPDX-License-Identifier: MIT
import UiDataGrid from '@scrcpy-plus/ui-data-grid/react'
import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../../common/i18n'
import store, { formatMemory } from '../store'
import style from './ProcessManager.module.scss'

const numeric = (left: string, right: string) => parseFloat(left) - parseFloat(right)
const columns = computed(() => [
  { id: 'name', title: t('processName'), sortable: true, weight: 4 },
  { id: 'type', title: t('type'), sortable: true, weight: 2 },
  { id: 'memory', title: t('memory'), sortable: true, weight: 2,
    comparator: (left: number, right: number) => left - right, format: formatMemory },
  { id: 'cpu', title: '% CPU', sortable: true, comparator: numeric },
  { id: 'pid', title: 'PID', sortable: true, comparator: numeric },
])

export default observer(function ProcessManager() {
  const host = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(160)
  useEffect(() => {
    const surface = host.current!
    const layout = new ResizeObserver(() => setHeight(Math.max(48, surface.clientHeight)))
    layout.observe(surface)
    return () => layout.disconnect()
  }, [])
  const visible = store.visible
  const rows = useMemo(() => visible.map((row, index) => ({
    key: row.managed === false ? 'extra-' + index + '-' + row.pid : row.pid + '-' + row.creationTime,
    source: row,
    name: row.name, type: row.type, memory: row.memory * 1024,
    cpu: row.cpu.toFixed(1), pid: String(row.pid),
  })), [visible])
  return <>
    {store.error && <div role="alert" className={style.status}>
      {t('toolProcessLoadError')} <button type="button" onClick={() => void store.refresh()}>{t('retry')}</button>
    </div>}
    {!rows.length && <div role="status" className={style.status}>
      {store.error ? t('toolProcessUnavailable') : store.loading ? t('toolLoading') : t('toolProcessEmpty')}
    </div>}
    <div className={style.grid} ref={host} role="region" aria-label={t('processManager')} aria-busy={store.loading}>
      <UiDataGrid data={rows} uniqueId="key" selectable selectOnNavigate height={height} rowHeight={28}
        rowAccessibility={row => ({
          label: `${row.name}, PID ${row.pid}`, dataset: { processPid: row.pid },
        })}
        headerContextMenu={false} theme={store.theme}
        columns={columns.get()}
        onSelect={node => {
          const selected = Array.isArray(node) ? node[0] : node
          store.select(selected?.data.source ?? null)
        }}
        onDeselect={() => store.select(null)} />
    </div>
  </>
})
