// SPDX-License-Identifier: MIT
import Menu from '@scrcpy-plus/ui-menu'

export interface IColumn {
  id: string
  title: string
  sortable?: boolean
  visible?: boolean
  weight?: number
  comparator?: (left: any, right: any) => number
}
export interface IOptions {
  columns: IColumn[]
  height?: number
  minHeight?: number
  maxHeight?: number
  rowHeight?: number
  filter?: string | RegExp | ((node: DataGridNode) => boolean)
  selectable?: boolean
  multiSelections?: boolean
  headerContextMenu?: boolean
  theme?: string
}
export interface IDataGridNodeOptions { selectable?: boolean }
type RowData = Record<string, any>
type RowInput = RowData | [RowData, IDataGridNodeOptions]
type Listener = (...args: any[]) => void
const prefix = 'ui-data-grid-'
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string) {
  const el = document.createElement(tag)
  el.className = prefix + name
  return el
}
function rowHeight(value?: number) {
  return typeof value === 'number' && value >= 16 && value <= 80 ? Math.round(value) : 20
}
function sortValue(value: any) { return value?.nodeType === 1 ? value.textContent ?? '' : value }
function cellText(value: any): string { return String(sortValue(value) ?? '') }

export class DataGridNode {
  readonly container = element('tr', 'node')
  selectable: boolean
  private rendered?: RowData
  private dirty = true
  private layout?: string[]
  constructor(private grid: DataGrid, public data: RowData, options: IDataGridNodeOptions) {
    this.selectable = !!options.selectable
    Object.assign(this.container, { dataGridNode: this })
  }
  update(data: RowData, selectable: boolean) {
    this.data = data
    this.selectable = selectable
    this.dirty = true
  }
  text() { return this.grid.getOption('columns').map(column => cellText(this.data[column.id])).join(' ') }
  select() { this.container.classList.add(prefix + 'selected') }
  deselect() { this.container.classList.remove(prefix + 'selected') }

  render(force = true) {
    const ids = this.grid.visibleIds
    this.container.classList.toggle(prefix + 'selectable', this.selectable)
    if (!force && this.layout === ids && !this.dirty) return
    this.dirty = false
    const cells = this.container.cells
    while (cells.length > ids.length) this.container.deleteCell(-1)
    for (const [index, id] of ids.entries()) {
      const cell = cells[index] ?? this.container.insertCell()
      const value = this.data[id]
      if (this.layout === ids && this.rendered && this.rendered[id] === value) continue
      if (value?.nodeType === 1) cell.replaceChildren(value)
      else cell.textContent = cellText(value)
    }
    this.layout = ids
    this.rendered = { ...this.data }
  }
}

export default class DataGrid {
  nodes: DataGridNode[] = []
  visibleIds: string[] = []
  private view: DataGridNode[] = []
  private selected: DataGridNode[] = []
  private anchor?: DataGridNode
  private options: IOptions
  private listeners = new Map<string, Set<Listener>>()
  private head = element('div', 'header-container')
  private header = element('table', 'header')
  private viewport = element('div', 'data-container')
  private space = element('div', 'data-space')
  private table = element('table', 'data')
  private body = this.table.createTBody()
  private columns: IColumn[] = []
  private sort?: { id: string; ascending: boolean }
  private widths = new Map<string, number>()
  private visibility = new Map<string, boolean>()
  private resize?: ResizeObserver
  private stopDrag?: () => void
  private media = window.matchMedia?.('(prefers-color-scheme: dark)')
  private clicks = new Map<ReturnType<typeof setTimeout>, DataGridNode>()
  private headerMenu?: Menu
  private destroyed = false
  private originalTab: string | null
  private fitted = false

  constructor(readonly container: HTMLElement, options: IOptions) {
    this.originalTab = container.getAttribute('tabindex')
    this.options = { minHeight: 41, maxHeight: Infinity, selectable: false, multiSelections: false,
      headerContextMenu: false, filter: '', ...options, rowHeight: rowHeight(options.rowHeight) }
    container.classList.add('ui-data-grid')
    container.tabIndex = 0
    this.head.append(this.header)
    this.space.append(this.table)
    this.viewport.append(this.space)
    container.append(this.head, this.viewport)
    this.viewport.addEventListener('scroll', this.paint)
    this.container.addEventListener('click', this.blankClick)
    this.body.addEventListener('click', this.rowEvent)
    this.body.addEventListener('dblclick', this.rowEvent)
    this.body.addEventListener('contextmenu', this.rowEvent)
    this.head.addEventListener('contextmenu', this.showColumns)
    this.media?.addEventListener?.('change', this.setTheme)
    this.setTheme()
    this.updateColumns()
    this.measure()
    if (typeof window.ResizeObserver === 'function') {
      this.resize = new window.ResizeObserver(() => this.measure())
      this.resize.observe(container)
      if (container.parentElement) this.resize.observe(container.parentElement)
    }
  }

  on(name: string, listener: Listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set())
    this.listeners.get(name)!.add(listener)
    return this
  }
  off(name?: string, listener?: Listener) {
    if (!name) this.listeners.clear()
    else if (listener) this.listeners.get(name)?.delete(listener)
    else this.listeners.delete(name)
    return this
  }
  removeAllListeners(name?: string) { return this.off(name) }
  once(name: string, listener: Listener) {
    const run = (...args: any[]) => { this.off(name, run); listener(...args) }
    return this.on(name, run)
  }
  emit(name: string, ...args: any[]) {
    for (const listener of Array.from(this.listeners.get(name) ?? [])) listener(...args)
    return this
  }
  getOption<K extends keyof IOptions>(key: K) { return this.options[key] }
  setOption<K extends keyof IOptions>(key: K | Partial<IOptions>, value?: IOptions[K]) {
    if (typeof key === 'object') {
      for (const name of Object.keys(key) as (keyof IOptions)[]) this.setOption(name, key[name])
      return
    }
    const old = this.options[key]
    if (key === 'rowHeight') value = rowHeight(value as number) as IOptions[K]
    if (Object.is(value, old)) return
    if (key === 'columns' && (this.visibility.size || this.widths.size)) {
      // Translate the labels without resetting the user's column choices.
      value = (value as IColumn[]).map(column => ({
        ...column,
        ...(this.widths.has(column.id) ? { weight: this.widths.get(column.id) } : {}),
        ...(this.visibility.has(column.id) && column.visible === undefined ? { visible: this.visibility.get(column.id) } : {}),
      })) as IOptions[K]
    }
    this.options[key] = value!
    if (key === 'theme') this.setTheme()
    else if (key === 'columns') { this.updateColumns(); this.refresh() }
    else if (key === 'filter') this.refresh()
    else if (key === 'multiSelections' && !value) this.changeSelection(this.selected.slice(-1))
    else {
      if (key === 'height') this.fitted = false
      this.measure()
    }
    this.emit('changeOption', key, value, old)
  }
  private setTheme = () => {
    const theme = this.options.theme
    const dark = !theme || theme === 'auto' ? !!this.media?.matches : theme === 'dark'
    this.container.classList.toggle(prefix + 'theme-dark', dark)
    this.container.classList.toggle(prefix + 'theme-light', !dark)
  }

  append(data: RowData, options: IDataGridNodeOptions = {}) {
    const node = new DataGridNode(this, data, { selectable: this.options.selectable, ...options })
    this.nodes.push(node)
    this.refresh()
    return node
  }
  remove(node: DataGridNode) { this.nodes = this.nodes.filter(item => item !== node); this.refresh() }
  clear() { this.nodes = []; this.refresh() }
  setData(rows: RowInput[], uniqueId?: string) {
    const previous = new Map<any, DataGridNode>()
    if (uniqueId) for (const node of this.nodes) previous.set(node.data[uniqueId], node)
    this.nodes = rows.map(input => {
      const [data, settings] = Array.isArray(input) ? input : [input, {}]
      const selectable = settings.selectable ?? !!this.options.selectable
      const node = uniqueId ? previous.get(data[uniqueId]) : undefined
      if (!node) return new DataGridNode(this, data, { selectable })
      previous.delete(data[uniqueId!])
      node.update(data, selectable)
      return node
    })
    this.refresh()
  }

  getSelected() { return this.selected.slice() }
  clearSelection() { this.changeSelection([]) }
  getActiveNode(): DataGridNode | null { return this.selected[this.selected.length - 1] ?? null }
  selectSingle(node: DataGridNode) {
    if (!node?.selectable || !this.view.includes(node)) return
    this.anchor = node
    this.changeSelection([node])
  }
  private changeSelection(next: DataGridNode[]) {
    if (next.length === this.selected.length && next.every((node, i) => node === this.selected[i])) return
    this.selected.forEach(node => node.deselect())
    this.selected = next
    next.forEach(node => node.select())
    if (!next.includes(this.anchor!)) this.anchor = next.at(-1)
    if (next.length) this.emit('select', this.options.multiSelections ? next.slice() : next[0])
    else this.emit('deselect')
  }
  private blankClick = (event: MouseEvent) => {
    const control = (event.target as Element).closest('.' + prefix + 'node, .' + prefix + 'sortable, .' + prefix + 'resizer')
    if (!control) this.changeSelection([])
  }
  private rowEvent = (event: MouseEvent) => {
    const row = (event.target as Element).closest<HTMLTableRowElement>('tr')
    const node: DataGridNode | undefined = (row as (HTMLTableRowElement & { dataGridNode?: DataGridNode }) | null)?.dataGridNode
    if (!node) return
    const group = this.selected
    const deferCollapse = event.type === 'click' && this.options.multiSelections && group.length > 1 &&
      group.includes(node) && !event.ctrlKey && !event.metaKey && !event.shiftKey
    if (event.type === 'dblclick') {
      for (const [timer, clicked] of this.clicks) {
        if (clicked !== node) continue
        clearTimeout(timer)
        this.clicks.delete(timer)
      }
    } else if (event.type === 'contextmenu') {
      event.preventDefault()
      if (node.selectable && !group.includes(node)) this.selectSingle(node)
    } else if (node.selectable) {
      const many = this.options.multiSelections
      if (many && event.shiftKey && this.anchor) {
        const ends = [this.view.indexOf(this.anchor), this.view.indexOf(node)].sort((a, b) => a - b)
        this.changeSelection(this.view.slice(ends[0], ends[1] + 1).filter(item => item.selectable))
      } else if (many && (event.ctrlKey || event.metaKey)) {
        this.changeSelection(this.selected.includes(node) ? this.selected.filter(item => item !== node) : [...this.selected, node])
        if (this.selected.includes(node)) this.anchor = node
      } else if (!deferCollapse) this.selectSingle(node)
    }
    const emit = () => this.emit(event.type, event, this.options.multiSelections ? this.getSelected() : node)
    if (event.type === 'click') {
      const timer = setTimeout(() => {
        this.clicks.delete(timer)
        if (!this.view.includes(node)) return
        if (deferCollapse && group === this.selected) this.selectSingle(node)
        emit()
      }, 200)
      this.clicks.set(timer, node)
    } else emit()
  }

  private refresh() {
    const option = this.options.filter
    const filter = typeof option === 'string' ? option.trim().toLowerCase() : option
    this.view = this.nodes.filter(node => {
      if (!filter) return true
      if (typeof filter === 'function') return filter(node)
      if (typeof filter === 'string') return node.text().toLowerCase().includes(filter)
      filter.lastIndex = 0
      return filter.test(node.text())
    })
    const column = this.columns.find(column => column.id === this.sort?.id)
    if (column && this.sort) {
      const compare = column.comparator ?? ((a, b) => collator.compare(cellText(a), cellText(b)))
      const direction = this.sort.ascending ? 1 : -1
      this.view.sort((a, b) => direction * compare(sortValue(a.data[column.id]), sortValue(b.data[column.id])))
    }
    if (this.selected.length) {
      const visible = new Set(this.view)
      this.changeSelection(this.selected.filter(node => node.selectable && visible.has(node)))
    }
    this.measure()
  }
  fit() { this.fitted = true; this.measure() }
  private measure() {
    if (this.destroyed) return
    const pixels = this.options.rowHeight!
    this.container.style.setProperty('--ui-data-grid-row-height', pixels + 'px')
    this.space.style.height = this.view.length * pixels + 'px'
    const header = this.head.offsetHeight || this.header.offsetHeight || 20
    const border = Math.max(0, this.container.offsetHeight - this.container.clientHeight)
    const automatic = Math.min(this.options.maxHeight ?? Infinity,
      Math.max(this.options.minHeight ?? 41, header + border + this.view.length * pixels))
    let height = this.options.height ?? automatic
    const parent = this.container.parentElement
    if (this.fitted && parent) {
      const style = window.getComputedStyle(parent)
      height = parent.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)
    }
    this.viewport.style.height = Math.max(0, height - header - border) + 'px'
    this.head.style.marginRight = Math.max(0, this.viewport.offsetWidth - this.viewport.clientWidth) + 'px'
    this.paint()
  }

  private paint = () => {
    const pixels = this.options.rowHeight!
    const count = Math.max(1, Math.ceil((this.viewport.clientHeight || parseFloat(this.viewport.style.height) || pixels) / pixels))
    const first = Math.max(0, Math.min(this.view.length - count, Math.floor(this.viewport.scrollTop / pixels)))
    // Application themes use nth-child(even) for stripes. Start each window
    // on an even record index so parity survives virtual scroll.
    const start = 2 * Math.floor(Math.max(0, first - 4) / 2)
    const wanted = this.view.slice(start, first + count + 5)
    const active = document.activeElement as HTMLElement | null
    const focused = active?.closest<HTMLTableRowElement>('tr')
    const owned = !!focused && this.body.contains(focused)
    const keep = new Set(wanted.map(node => node.container))
    for (const row of Array.from(this.body.rows)) if (!keep.has(row)) row.remove()
    for (const [index, node] of wanted.entries()) {
      node.render(false)
      if (this.body.rows[index] !== node.container) this.body.insertBefore(node.container, this.body.rows[index] ?? null)
    }
    this.table.style.top = start * pixels + 'px'
    if (owned && document.activeElement !== active) {
      if (this.container.closest('[inert]') || (document.activeElement !== document.body &&
        !this.container.contains(document.activeElement))) return
      if (active?.isConnected) { active.focus({ preventScroll: true }); return }
      const previousIndex = this.view.indexOf((focused as any).dataGridNode)
      const candidates = this.view.slice(first, first + count).map(node => node.container)
      if (previousIndex >= first + count) candidates.reverse()
      if (focused!.isConnected) candidates.unshift(focused!)
      for (const row of candidates) {
        if (!row.hasAttribute('tabindex') && focused!.tabIndex >= 0) row.tabIndex = focused!.tabIndex
        const focusable = row.tabIndex >= 0 ? row : row.querySelector<HTMLElement>(
          'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [contenteditable="true"], [tabindex]:not([tabindex="-1"])')
        if (focusable && !focusable.closest('[inert]')) {
          focusable.focus({ preventScroll: true })
          if (document.activeElement === focusable) return
        }
      }
      this.container.focus({ preventScroll: true })
    }
  }

  private updateColumns() {
    const all = this.options.columns ?? []
    const columns = all.filter(column => column.visible !== false)
    const same = columns.length === this.visibleIds.length && columns.every((col, i) => col.id === this.visibleIds[i])
    this.columns = columns
    if (same && this.header.rows.length) {
      columns.forEach((col, i) => this.label(this.header.rows[0].cells[i], col))
    } else {
      this.stopDrag?.()
      this.visibleIds = columns.map(col => col.id)
      this.header.replaceChildren()
      this.table.querySelector('colgroup')?.remove()
      const row = this.header.createTHead().insertRow()
      for (const [index, col] of columns.entries()) {
        const th = document.createElement('th')
        th.scope = 'col'
        this.label(th, col)
        th.onclick = () => {
          if (!this.columns[index]?.sortable) return
          this.sort = { id: col.id, ascending: this.sort?.id !== col.id || !this.sort.ascending }
          this.updateColumns()
          this.refresh()
        }
        if (index < columns.length - 1) {
          const grip = element('div', 'resizer')
          grip.onpointerdown = event => this.startDrag(event, index)
          grip.onclick = event => event.stopPropagation()
          th.append(grip)
        }
        row.append(th)
      }
      for (const table of [this.header, this.table]) {
        const group = document.createElement('colgroup')
        columns.forEach(() => group.append(document.createElement('col')))
        table.prepend(group)
      }
    }
    this.sizeColumns()
  }
  private label(th: HTMLTableCellElement, col: IColumn) {
    th.dataset.id = col.id
    th.classList.toggle(prefix + 'sortable', !!col.sortable)
    const tag = col.sortable ? 'button' : 'span'
    let label = th.firstElementChild
    if (!label || label.localName !== tag) {
      const replacement = document.createElement(tag)
      if (col.sortable) {
        replacement.setAttribute('type', 'button')
        replacement.className = prefix + 'sort-button'
      }
      if (label) label.replaceWith(replacement)
      else th.prepend(replacement)
      label = replacement
    }
    if (label.textContent !== col.title) label.textContent = col.title
    const order = this.sort?.id === col.id ? this.sort.ascending ? 'ascending' : 'descending' : 'none'
    th.setAttribute('aria-sort', order)
    if (order === 'none') delete th.dataset.order
    else th.dataset.order = order
  }
  private weight(col: IColumn) {
    return this.widths.get(col.id) ?? (col.weight! > 0 ? col.weight! : 100 / this.columns.length)
  }
  private sizeColumns() {
    const weights = this.columns.map(col => this.weight(col))
    const total = weights.reduce((sum, n) => sum + n, 0)
    for (const table of [this.header, this.table]) {
      table.querySelectorAll('col').forEach((col, i) => { col.style.width = weights[i] * 100 / total + '%' })
    }
  }
  private startDrag(event: PointerEvent, index: number) {
    if (event.button !== 0) return
    event.preventDefault()
    this.stopDrag?.()
    const cells = this.header.rows[0].cells
    const initial = Array.from(cells, cell => cell.getBoundingClientRect().width)
    const pair = initial[index] + initial[index + 1]
    if (!pair) return
    const leftColumn = this.columns[index], rightColumn = this.columns[index + 1]
    const pairWeight = this.weight(leftColumn) + this.weight(rightColumn)
    const minimum = Math.min(16, pair / 2)
    let moved = false
    const move = (next: PointerEvent) => {
      moved = true
      const left = Math.max(minimum, Math.min(pair - minimum, initial[index] + next.clientX - event.clientX))
      this.widths.set(leftColumn.id, pairWeight * left / pair)
      this.widths.set(rightColumn.id, pairWeight * (pair - left) / pair)
      this.sizeColumns()
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      this.stopDrag = undefined
      if (moved && !this.destroyed) {
        this.options.columns = this.options.columns.map(column => this.widths.has(column.id)
          ? { ...column, weight: this.widths.get(column.id) } : column)
        this.emit('changeColumn')
      }
    }
    this.stopDrag = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
  }
  private showColumns = (event: MouseEvent) => {
    if (!this.options.headerContextMenu) return
    event.preventDefault()
    this.headerMenu?.destroy()
    this.headerMenu = Menu.build(this.options.columns.map(col => ({
      label: col.title, type: 'checkbox', checked: col.visible !== false,
      enabled: col.visible === false || this.columns.length > 1,
      click: () => {
        if (this.destroyed) return
        this.visibility.set(col.id, col.visible === false)
        this.setOption('columns', this.options.columns.map(item => item.id === col.id ? { ...item, visible: col.visible === false } : item))
        this.emit('changeColumn')
      },
    })))
    this.headerMenu.show(event.clientX, event.clientY)
  }
  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.stopDrag?.()
    this.headerMenu?.destroy()
    this.resize?.disconnect?.()
    this.media?.removeEventListener?.('change', this.setTheme)
    for (const timer of this.clicks.keys()) clearTimeout(timer)
    this.clicks.clear()
    this.viewport.removeEventListener('scroll', this.paint)
    this.container.removeEventListener('click', this.blankClick)
    this.body.removeEventListener('click', this.rowEvent)
    this.body.removeEventListener('dblclick', this.rowEvent)
    this.body.removeEventListener('contextmenu', this.rowEvent)
    this.head.removeEventListener('contextmenu', this.showColumns)
    this.head.remove()
    this.viewport.remove()
    this.container.style.removeProperty('--ui-data-grid-row-height')
    this.container.classList.remove('ui-data-grid', prefix + 'theme-dark', prefix + 'theme-light')
    if (this.originalTab === null) this.container.removeAttribute('tabindex')
    else this.container.setAttribute('tabindex', this.originalTab)
    this.nodes = this.view = this.selected = []
    this.emit('destroy')
    this.listeners.clear()
  }
}

if (typeof module !== 'undefined' && typeof exports !== 'undefined' && exports.default === DataGrid) {
  Object.assign(module, { exports: Object.assign(DataGrid, { default: DataGrid, DataGridNode }) })
}
