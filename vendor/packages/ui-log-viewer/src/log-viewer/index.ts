// SPDX-License-Identifier: MIT
import Component from '../share/Component.js'
import VirtualList from '@scrcpy-plus/ui-virtual-list'

export interface IFilter {
  priority?: number
  processLabel?: string
  tag?: string
  message?: string
}

export interface IEntry {
  /** A new segment starts after a gap in reception. */
  segment?: number
  date: string | Date
  pid: number
  tid: number
  priority: number
  processLabel: string
  tag: string
  message: string
}

export interface IOptions {
  theme?: string
  entries?: IEntry[]
  filter?: IFilter
  maxNum?: number
  view?: 'standard' | 'compact'
  wrapLongLines?: boolean
  singleLinePreview?: boolean
}

type Row = IEntry & { date: Date; container: HTMLElement }
const palette = [
  'blue',
  'purple',
  'cyan',
  'green',
  'magenta',
  'pink',
  'red',
  'orange',
  'yellow',
  'volcano',
  'geekblue',
  'gold',
  'lime',
]
const levels = ['', '', 'V', 'D', 'I', 'W', 'E', 'F']

function tagColor(tag: string) {
  let hash = 0
  for (const char of tag)
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return (
    'color-' +
    palette[hash % palette.length] +
    '-' +
    (6 + (Math.floor(hash / palette.length) % 5))
  )
}

function timestamp(date: Date, compact: boolean) {
  const pad = (n: number, digits = 2) => String(n).padStart(digits, '0')
  const time =
    [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((n) => pad(n))
      .join(':') +
    '.' +
    pad(date.getMilliseconds(), 3)
  return compact
    ? time
    : [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(
        '-',
      ) +
        ' ' +
        time
}

export default class LogViewer extends Component<IOptions> {
  private entries: Row[] = []
  private firstId = 0
  private current?: HTMLElement
  private displayEntries: Row[] = []
  private rowData = new WeakMap<HTMLElement, Row>()
  private list: VirtualList
  private viewport: HTMLElement
  private filters = { priority: 0, tag: '', processLabel: '', message: '' }

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'ui-log-viewer', {
      theme: 'light',
      maxNum: 10000,
      entries: [],
      view: 'standard',
      wrapLongLines: false,
      ...options,
    })
    this.viewport = container.ownerDocument.createElement('div')
    this.viewport.className = this.c('virtual-list')
    container.append(this.viewport)
    this.list = new VirtualList(this.viewport, {
      theme: this.options.theme,
      autoScroll: true,
    })
    this.addSubComponent(this.list)
    container.addEventListener('contextmenu', this.contextMenu)
    this.readFilter()
    this.wrap()
    this.on('changeOption', (key: keyof IOptions) => {
      switch (key) {
        case 'filter':
          this.readFilter()
          this.refresh()
          this.scrollToEnd()
          break
        case 'entries':
          this.replaceEntries()
          break
        case 'maxNum':
          this.trim(true)
          break
        case 'view':
          for (const row of this.entries) this.format(row)
          this.list.update()
          break
        case 'wrapLongLines':
          if (this.options.singleLinePreview) this.updateMessages()
          this.wrap()
          break
        case 'singleLinePreview':
          this.updateMessages()
          this.list.update()
          break
      }
    })
    this.replaceEntries()
  }

  private readFilter() {
    const f = this.options.filter
    this.filters = {
      priority: f?.priority || 0,
      processLabel: (f?.processLabel || '').trim().toLowerCase(),
      tag: (f?.tag || '').trim().toLowerCase(),
      message: (f?.message || '').trim().toLowerCase(),
    }
  }

  private matches(entry: Row) {
    return (
      entry.priority >= this.filters.priority &&
      (entry.processLabel || '').toLowerCase().includes(this.filters.processLabel) &&
      (entry.tag || '').toLowerCase().includes(this.filters.tag) &&
      (!this.filters.message ||
        entry.message.toLowerCase().includes(this.filters.message))
    )
  }

  private wrap() {
    this.container.classList.toggle(
      this.c('wrap-long-lines'),
      !!this.options.wrapLongLines,
    )
    this.list.update()
  }

  private contextMenu = (event: MouseEvent) => {
    const el = (event.target as Element)?.closest?.<HTMLElement>(
      this.c('.entry'),
    )
    const row = el && this.rowData.get(el)
    if (!row) {
      this.emit('contextmenu', event)
      return
    }
    const { container, ...entry } = row
    this.emit('contextmenu', event, { ...entry, date: new Date(entry.date) })
  }

  private displayMessage(message: string) {
    if (!this.options.singleLinePreview) return message.trim()
    if (this.options.wrapLongLines || !/[\r\n]/.test(message)) return message
    // Show a match in a folded stack trace without changing the copied entry.
    if (this.filters.message) {
      for (const [line] of message.matchAll(/[^\r\n]+/g)) {
        if (line.toLowerCase().includes(this.filters.message)) return line
      }
    }
    return message.split(/\r\n?|\n/, 1)[0]
  }

  private updateMessages(rows = this.entries) {
    for (const row of rows) {
      const message = row.container.lastElementChild
      const text = this.displayMessage(row.message)
      if (message && message.textContent !== text) message.textContent = text
    }
  }

  private format(row: Row) {
    const compact = this.options.view === 'compact'
    const level = levels[row.priority] || ''
    const el = row.container
    const doc = el.ownerDocument
    el.className = this.c('entry' + (level ? ' ' + level : ''))
    el.replaceChildren()
    const field = (names: string, value: string) => {
      const span = doc.createElement('span')
      span.className = this.c(names)
      span.textContent = value
      if (el.firstChild) el.append(' ')
      el.append(span)
    }
    field('date', timestamp(row.date, compact))
    if (!compact) {
      field('pid', row.pid + '-' + row.tid)
      field('tag ' + tagColor(row.tag || ''), row.tag || '')
      field('process-label', row.processLabel || '')
    }
    field('priority', level || '?')
    field('message', this.displayMessage(row.message))
  }

  private refresh() {
    this.displayEntries = this.entries.filter((row) => this.matches(row))
    if (this.options.singleLinePreview && !this.options.wrapLongLines) {
      this.updateMessages(this.displayEntries.filter(row => /[\r\n]/.test(row.message)))
    }
    this.list.setItems(this.displayEntries.map((row) => row.container))
  }

  private trim(immediate = false) {
    const max = Math.floor(this.options.maxNum ?? 10000)
    const batch = immediate || max <= 500 ? 1 : Math.round(max / 10)
    if (max <= 0 || this.entries.length < max + batch) return false
    const removed = this.entries.splice(0, this.entries.length - max)
    this.firstId += removed.length
    if (removed.some(row => row.container === this.current)) this.current = undefined
    this.refresh()
    return true
  }

  private replaceEntries() {
    this.clear()
    for (const entry of this.options.entries || []) this.append(entry)
  }

  append(entry: IEntry) {
    if (this.disposed) return
    const row = {
      ...entry,
      date: new Date(entry.date),
      container: this.container.ownerDocument.createElement('div'),
    }
    this.rowData.set(row.container, row)
    this.format(row)
    this.entries.push(row)
    if (!this.trim() && this.matches(row)) {
      this.displayEntries.push(row)
      this.list.append(row.container)
    }
  }

  clear() {
    this.firstId += this.entries.length
    this.current = undefined
    this.entries = []
    this.displayEntries = []
    this.rowData = new WeakMap()
    this.list.clear()
  }

  hasSelection() {
    return !!this.getSelection()
  }

  hasMatches() {
    return this.displayEntries.length > 0
  }

  // Add this offset to an index in the 'all' snapshot. IDs never repeat,
  // including after a batch eviction or a clear.
  get historyStart() {
    return this.firstId
  }

  reveal(id: number) {
    const row = this.entries[id - this.firstId]
    if (!row) return 'expired'
    if (!this.matches(row)) return 'hidden'
    this.current?.removeAttribute('aria-current')
    this.current = row.container
    this.current.setAttribute('aria-current', 'true')
    this.list.scrollToItem(row.container)
    return 'shown'
  }

  snapshot(scope: 'filtered' | 'all') {
    const rows = scope === 'all' ? this.entries : this.displayEntries
    return rows.map(({ container, ...entry }) => ({
      ...entry,
      date: new Date(entry.date),
    }))
  }

  getSelection() {
    const selection = this.container.ownerDocument.getSelection()
    if (
      !selection ||
      selection.isCollapsed ||
      !this.container.contains(selection.anchorNode)
    )
      return ''
    return selection.toString()
  }

  scrollToEnd() {
    this.list.scrollToEnd()
  }

  destroy() {
    this.container.removeEventListener('contextmenu', this.contextMenu)
    this.container.classList.remove(this.c('wrap-long-lines'))
    this.clear()
    super.destroy()
    this.viewport.remove()
  }
}
// The historical CommonJS entry is directly constructible as well as .default.
if (
  typeof exports !== 'undefined' &&
  typeof module !== 'undefined' &&
  exports.default === LogViewer
) {
  module.exports = Object.assign(LogViewer, { default: LogViewer })
}
