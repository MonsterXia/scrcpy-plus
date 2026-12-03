import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { IpcGetTopBundle } from 'common/types'
import { t } from 'common/util'
import type DataGrid from 'luna-data-grid'
import LunaDataGrid from 'luna-data-grid/react'
import { useWindowResize } from 'share/renderer/lib/hooks'
import store from '../../store'
import Style from './Webview.module.scss'

interface WebviewPage {
  id?: string
  title: string
  url: string
  type: string
  faviconUrl?: string
  desktopWebSocketDebuggerUrl?: string | null
}

type WebviewRow = Pick<WebviewPage, 'id' | 'url' | 'type' | 'desktopWebSocketDebuggerUrl'> & {
  gridKey: string | number
  titleText: string
  title: HTMLSpanElement
}

interface Catalog {
  bundle: Awaited<ReturnType<IpcGetTopBundle>>
  rows: WebviewRow[]
  selectedId?: string
}

const emptyCatalog: Catalog = { bundle: { name: '', pid: 0 }, rows: [] }
const pollInterval = 2000
const columns = computed(() =>
  [
    { id: 'title', title: t('title'), weight: 20 },
    { id: 'url', title: 'URL' },
    { id: 'type', title: t('type'), weight: 10 },
  ].map((column) => ({ ...column, sortable: true })),
)

function toRows(pages: WebviewPage[]): WebviewRow[] {
  const occurrences = new Map<string, number>()
  for (const { id } of pages) {
    if (typeof id === 'string') occurrences.set(id, (occurrences.get(id) ?? 0) + 1)
  }
  return pages.map((page, index) => {
    const { url, type, title: titleText, faviconUrl, desktopWebSocketDebuggerUrl } = page
    const id = typeof page.id === 'string' && page.id.trim() && occurrences.get(page.id) === 1
      ? page.id
      : undefined
    const title = document.createElement('span')
    if (faviconUrl) {
      const icon = document.createElement('img')
      icon.src = faviconUrl
      title.append(icon)
    }
    title.append(titleText ?? '')
    // Numeric keys display missing or duplicate IDs without making them selectable.
    return { gridKey: id ?? index, id, url, type, titleText, title, desktopWebSocketDebuggerUrl }
  })
}

function harmonyInspector(id: string | undefined, endpoint: string | null | undefined) {
  if (!id || typeof endpoint !== 'string') return
  // The Harmony discovery path exposes a local TCP forward. Keep the inspector
  // destination fixed and accept only the selected page's socket.
  const target = /^ws:\/\/((?:localhost|127\.0\.0\.1):([0-9]{1,5})\/devtools\/page\/([A-Za-z0-9_-]+))$/.exec(endpoint)
  if (!target || target[0] !== endpoint || target[3] !== id) return
  const port = Number(target[2])
  if (port === 0 || port > 65535) return
  return `devtools://devtools/bundled/inspector.html?ws=${target[1]}`
}

export default observer(function Webview() {
  const [catalog, setCatalog] = useState(emptyCatalog)
  const dataGridRef = useRef<DataGrid>(null)
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [read, setRead] = useState(false)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const refreshRef = useRef<() => void>(undefined)

  const connectKey = store.target?.key
  const active = store.panel === 'webview'
  const android = store.target?.platform === 'android'

  useEffect(() => {
    setCatalog(emptyCatalog)
    setLoading(false)
    setError(false)
    setRead(false)
    if (!connectKey || !active) return

    const device = connectKey
    let stopped = false
    let reading = false
    let nextPoll: ReturnType<typeof setTimeout> | undefined
    const current = () =>
      !stopped && store.panel === 'webview' && store.target?.key === device

    async function scan() {
      if (reading || !current()) return
      clearTimeout(nextPoll)
      reading = true
      setLoading(true)
      try {
        const bundle = await main.getTopBundle(device)
        if (!current()) return
        const pages: WebviewPage[] = bundle.pid
          ? await main.getWebviews(device, bundle.pid)
          : []
        if (!current()) return
        const rows = toRows(pages)
        setCatalog((previous) => {
          const selectedId = previous.selectedId !== undefined && previous.bundle.pid === bundle.pid
            ? rows.find(({ id }) => id === previous.selectedId)?.id
            : undefined
          return { bundle, rows, selectedId }
        })
        setRead(true)
        setError(false)
      } catch {
        if (!current()) return
        setCatalog(emptyCatalog)
        setError(true)
      } finally {
        reading = false
        if (current()) {
          setLoading(false)
          nextPoll = setTimeout(scan, pollInterval)
        }
      }
    }

    refreshRef.current = () => void scan()
    void scan()
    return () => {
      stopped = true
      refreshRef.current = undefined
      clearTimeout(nextPoll)
    }
  }, [connectKey, active])

  const { bundle, rows, selectedId } = catalog
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return rows.filter((row) =>
      [row.titleText, row.url, row.type].some((value) =>
        String(value || '')
          .toLowerCase()
          .includes(query),
      ),
    )
  }, [rows, filter])
  const gridRows = useMemo(() => visible.map((row): [WebviewRow, { selectable: boolean }] =>
    [row, { selectable: row.id !== undefined }],
  ), [visible])
  const selection = selectedId === undefined ? undefined : visible.find((row) => row.id === selectedId)
  const inspectorUrl = !android && harmonyInspector(selection?.id, selection?.desktopWebSocketDebuggerUrl)
  const browserUrl = selection && (!android || /^https?:\/\//i.test(selection.url))
    ? selection.url
    : undefined

  function select(id?: string) {
    setCatalog((current) =>
      current.selectedId === id ? current : { ...current, selectedId: id },
    )
  }

  const actionIsCurrent = () =>
    connectKey && store.target?.key === connectKey && store.panel === 'webview'

  async function inspect() {
    if (!connectKey || !selection?.id || !actionIsCurrent()) return
    if (!android) {
      if (inspectorUrl) main.openWindow(inspectorUrl, 'devtools')
      return
    }
    try {
      await main.inspectAndroidWebview(connectKey, bundle.pid, selection.id)
    } catch {
      if (actionIsCurrent()) setError(true)
    }
  }
  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const enhance = () => {
      surface.querySelector('.luna-data-grid')?.setAttribute('tabindex', '-1')
      surface
        .querySelectorAll<HTMLElement>('.luna-data-grid-node')
        .forEach((row) => {
          const data = (row as HTMLElement & { dataGridNode?: { data: WebviewRow } }).dataGridNode?.data
          if (!data) return
          if (data.id === undefined) {
            row.removeAttribute('tabindex')
            delete row.dataset.webviewId
          } else {
            row.tabIndex = 0
            row.dataset.webviewId = data.id
          }
          row.setAttribute('aria-label', `${data.titleText}, ${data.url}`)
        })
    }
    enhance()
    const observer = new window.MutationObserver(enhance)
    observer.observe(surface, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [visible, bundle.pid])
  useWindowResize(() => dataGridRef.current?.fit())
  useEffect(() => {
    if (active) dataGridRef.current?.fit()
  }, [active])
  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const observer = new window.ResizeObserver(() => dataGridRef.current?.fit())
    observer.observe(surface)
    return () => observer.disconnect?.()
  }, [])
  return (
    <div className={Style.page} data-webview aria-busy={loading}>
      <header className={Style.heading}>
        <h1>{t('webview')}</h1>
        <p>{t('webviewDescription')}</p>
      </header>
      <div className={Style.toolbar}>
        <input
          type="search"
          aria-label={t('webviewSearch')}
          placeholder={t('webviewSearch')}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <span className={Style.bundle} data-bundle>
          {bundle.name}
        </span>
        <div className={Style.actions}>
          <button
            type="button"
            data-action="refresh"
            disabled={!connectKey || loading}
            onClick={() => refreshRef.current?.()}
          >
            {t('refresh')}
          </button>
          <button
            type="button"
            data-action="debug"
            disabled={!selection || (!android && !inspectorUrl)}
            onClick={() => void inspect()}
          >
            {t('inspect')}
          </button>
          <button
            type="button"
            data-action="browser"
            disabled={!browserUrl}
            onClick={() => {
              if (browserUrl && actionIsCurrent()) main.openExternal(browserUrl)
            }}
          >
            {t('openWithBrowser')}
          </button>
        </div>
      </div>
      {error && (
        <div className={Style.error} role="alert">
          <span>{t('webviewLoadError')}</span>
          <button
            type="button"
            disabled={loading}
            onClick={() => refreshRef.current?.()}
          >
            {t('retry')}
          </button>
        </div>
      )}
      <div
        className={Style.body}
        ref={surfaceRef}
        onKeyDown={(event) => {
          const row = (event.target as HTMLElement).closest<HTMLElement>(
            '[data-webview-id]',
          )
          if (!row) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            row.click()
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const rows = Array.from(
              surfaceRef.current?.querySelectorAll<HTMLElement>(
                '[data-webview-id]',
              ) || [],
            )
            const next =
              rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)]
            if (next) {
              next.focus()
              next.click()
              next.scrollIntoView?.({ block: 'nearest' })
            }
          }
        }}
      >
        <LunaDataGrid
          rowHeight={28}
          key={bundle.pid}
          onSelect={(node) => select((Array.isArray(node) ? node[0] : node)?.data.id)}
          onDeselect={() => select()}
          columns={columns.get()}
          data={gridRows}
          selectable
          uniqueId="gridKey"
          onCreate={(grid) => {
            dataGridRef.current = grid
            grid.fit()
          }}
        />
        {!visible.length && !error && (
          <div className={Style.empty} role="status">
            {t(
              !connectKey
                ? 'targetNotConnected'
                : loading && !read
                  ? 'workspaceLoading'
                  : filter.trim() && rows.length
                    ? 'webviewNoResults'
                    : android ? 'androidWebviewEmpty' : 'webviewEmpty',
            )}
          </div>
        )}
      </div>
      <footer className={Style.footer} role="status">
        {selection && (
          <div className={Style.selectedUrl} data-selected-url>
            {selection.url}
          </div>
        )}
        {t(
          loading
            ? 'webviewReading'
            : read
              ? 'webviewRead'
              : 'webviewPollingHint',
        )}
      </footer>
    </div>
  )
})
