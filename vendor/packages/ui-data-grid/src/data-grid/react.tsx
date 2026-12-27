// SPDX-License-Identifier: MIT
import { useEffect, useRef } from 'react'
import DataGrid, { type DataGridNode, type IOptions, type RowData, type RowInput } from './index.js'

type Selection<T extends RowData> = DataGridNode<T> | DataGridNode<T>[]
interface GridProps<T extends RowData> extends IOptions<T> {
  data: RowInput<T>[]
  uniqueId?: string
  className?: string
  onCreate?: (grid: DataGrid<T>) => void
  onSelect?: (selection: Selection<T>) => void
  onDeselect?: () => void
  onClick?: (event: MouseEvent, selection: Selection<T>) => void
  onDoubleClick?: (event: MouseEvent, selection: Selection<T>) => void
  onContextMenu?: (event: PointerEvent, selection: Selection<T>) => void
  onColumnChange?: () => void
}
const options = ['columns', 'selectable', 'multiSelections', 'height', 'minHeight', 'maxHeight',
  'rowHeight', 'rowAccessibility', 'onRowActivate', 'selectOnNavigate', 'filter', 'headerContextMenu', 'theme'] as const

export default function UiDataGrid<T extends RowData>(props: GridProps<T>) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<DataGrid<T> | null>(null)
  const latest = useRef(props)
  latest.current = props
  const previous = useRef(props)

  useEffect(() => {
    const initial = latest.current
    const config: IOptions<T> = { columns: initial.columns }
    for (const name of options) {
      if (initial[name] !== undefined) Object.assign(config, { [name]: initial[name] })
    }
    const grid = new DataGrid<T>(host.current!, config)
    instance.current = grid
    grid.on('select', value => latest.current.onSelect?.(value))
    grid.on('deselect', () => latest.current.onDeselect?.())
    grid.on('click', (event, value) => latest.current.onClick?.(event, value))
    grid.on('dblclick', (event, value) => latest.current.onDoubleClick?.(event, value))
    grid.on('contextmenu', (event, value) => latest.current.onContextMenu?.(event, value))
    grid.on('changeColumn', () => latest.current.onColumnChange?.())
    initial.onCreate?.(grid)
    grid.setData(initial.data, initial.uniqueId)
    previous.current = initial
    return () => { grid.destroy(); instance.current = null }
  }, [])

  useEffect(() => {
    const grid = instance.current!
    for (const key of options) {
      if (props[key] !== previous.current[key]) grid.setOption(key, props[key])
    }
    if (props.data !== previous.current.data || props.uniqueId !== previous.current.uniqueId) {
      grid.setData(props.data, props.uniqueId)
    }
    previous.current = props
  })
  useEffect(() => {
    const root = host.current!
    const classes = (props.className ?? '').split(/\s+/).filter(Boolean)
    root.classList.add(...classes)
    return () => root.classList.remove(...classes)
  }, [props.className])
  return <div ref={host} />
}
