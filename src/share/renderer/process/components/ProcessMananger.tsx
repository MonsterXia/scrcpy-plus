// SPDX-License-Identifier: MIT
import LunaDataGrid from 'luna-data-grid/react'
import type { DataGridNode } from 'luna-data-grid'
import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { t } from '../../../common/i18n'
import store, { formatMemory } from '../store'
import style from './ProcessManager.module.scss'

const numeric = (left: string, right: string) => parseFloat(left) - parseFloat(right)
const columns = computed(() => [
  { id: 'name', title: t('processName'), sortable: true, weight: 4 },
  { id: 'type', title: t('type'), sortable: true, weight: 2 },
  { id: 'memory', title: t('memory'), sortable: true, weight: 2, comparator: numeric },
  { id: 'cpu', title: '% CPU', sortable: true, comparator: numeric },
  { id: 'pid', title: 'PID', sortable: true, comparator: numeric },
])
type RowElement = HTMLTableRowElement & { dataGridNode?: DataGridNode }

function navigate(event: KeyboardEvent<HTMLDivElement>) {
  const element = event.target as HTMLElement
  const cell = element.closest<HTMLElement>('th[data-id], [data-process-pid]')
  if (!cell) return
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    cell.click()
    return
  }
  if (!cell.hasAttribute('data-process-pid') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-process-pid]')]
  const next = rows[rows.indexOf(cell) + (event.key === 'ArrowDown' ? 1 : -1)]
  event.preventDefault()
  if (next) {
    next.focus()
    next.click()
    next.scrollIntoView({ block: 'nearest' })
  }
}

export default observer(function ProcessManager() {
  const host = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(160)
  useEffect(() => {
    const surface = host.current!
    const annotate = () => {
      for (const row of surface.querySelectorAll<RowElement>('.luna-data-grid-node')) {
        const data = row.dataGridNode?.data
        if (data) {
          // Luna sorts the numeric byte count. Format the rendered cell without
          // rounding its sort key, including two sizes with the same label.
          const cell = row.cells[2]
          const memory = formatMemory(Number(data.memory))
          if (cell && cell.textContent !== memory) cell.textContent = memory
          row.tabIndex = 0
          row.dataset.processPid = String(data.pid)
          row.setAttribute('aria-label', String(data.name) + ', PID ' + data.pid)
        }
      }
      for (const header of surface.querySelectorAll<HTMLElement>('th[data-id]')) header.tabIndex = 0
    }
    const layout = new ResizeObserver(() => setHeight(Math.max(48, surface.clientHeight)))
    layout.observe(surface)
    const content = new MutationObserver(annotate)
    content.observe(surface, { subtree: true, childList: true })
    annotate()
    return () => { content.disconnect(); layout.disconnect() }
  }, [])
  const visible = store.visible
  const rows = useMemo(() => visible.map((row, index) => ({
    key: row.managed === false ? 'extra-' + index + '-' + row.pid : row.pid + '-' + row.creationTime,
    index: String(index),
    name: row.name, type: row.type, memory: String(row.memory * 1024),
    cpu: row.cpu.toFixed(1), pid: String(row.pid),
  })), [visible])
  return <>
    {store.error && <div role="alert" className={style.status}>
      {t('toolProcessLoadError')} <button type="button" onClick={() => void store.refresh()}>{t('retry')}</button>
    </div>}
    {!rows.length && <div role="status" className={style.status}>
      {store.error ? t('toolProcessUnavailable') : store.loading ? t('toolLoading') : t('toolProcessEmpty')}
    </div>}
    <div className={style.grid} ref={host} role="region" aria-label={t('processManager')} aria-busy={store.loading} onKeyDown={navigate}>
      <LunaDataGrid data={rows} uniqueId="key" selectable height={height} rowHeight={28}
        headerContextMenu={false} theme={store.theme}
        columns={columns.get()}
        onSelect={node => {
          const selected = Array.isArray(node) ? node[0] : node
          store.select(selected ? visible[Number(selected.data.index)] : null)
        }}
        onDeselect={() => store.select(null)} />
    </div>
  </>
})
