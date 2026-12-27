import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { IpcGetTopBundle, ITarget } from 'common/types'
import { t } from 'common/util'
import type DataGrid from '@scrcpy-plus/ui-data-grid'
import UiDataGrid from '@scrcpy-plus/ui-data-grid/react'
import { useWindowResize } from 'share/renderer/lib/hooks'
import { notify } from 'share/renderer/lib/util'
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

type DeviceIdentity = Pick<ITarget, 'key' | 'platform'>

interface Catalog {
  device?: DeviceIdentity
  bundle: Awaited<ReturnType<IpcGetTopBundle>> & { generation?: number }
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
  return true
}

function readyKey(target: ITarget | null | undefined) {
  return !target?.state || target.state === 'ready' ? target?.key : undefined
}

const pageRow = '[data-webview-id]'

function syncPageRows(surface: HTMLDivElement) {
  surface.querySelector('.ui-data-grid')?.setAttribute('tabindex', '-1')
  const rows = surface.querySelectorAll<HTMLElement & { dataGridNode?: { data: WebviewRow } }>(
    '.ui-data-grid-node',
  )
  for (const row of rows) {
    const page = row.dataGridNode?.data
    if (!page) continue
    row.setAttribute('aria-label', `${page.titleText}, ${page.url}`)
    if (page.id !== undefined) {
      row.dataset.webviewId = page.id
      row.tabIndex = 0
    } else {
      delete row.dataset.webviewId
      row.removeAttribute('tabindex')
    }
  }
}

function navigatePageRows(event: KeyboardEvent<HTMLDivElement>) {
  const row = (event.target as HTMLElement).closest<HTMLElement>(pageRow)
  if (!row || !event.currentTarget.contains(row)) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    row.click()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(pageRow))
  const step = event.key === 'ArrowDown' ? 1 : -1
  const destination = rows[rows.indexOf(row) + step]
  if (destination) {
    destination.focus()
    destination.click()
    destination.scrollIntoView?.({ block: 'nearest' })
  }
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
  const pollingSession = useRef<symbol>(undefined)
  const latestForeground = useRef<Catalog['bundle']>(emptyCatalog.bundle)

  const connectKey = readyKey(store.toolDevice)
  const platform = store.toolDevice?.platform
  const active = store.panel === 'webview'
  const android = platform === 'android'

  function actionIsCurrent() {
    const target = store.toolDevice
    return connectKey !== undefined && readyKey(target) === connectKey &&
      target?.platform === platform && store.panel === 'webview'
  }

  useEffect(() => {
    latestForeground.current = emptyCatalog.bundle
    setCatalog(emptyCatalog)
    setLoading(false)
    setError(false)
    setRead(false)
    if (!connectKey || !platform || !active) return

    const device = { key: connectKey, platform }
    const session = Symbol()
    pollingSession.current = session
    let reading = false
    let nextPoll: ReturnType<typeof setTimeout> | undefined
    const current = () => pollingSession.current === session && actionIsCurrent()

    async function scan() {
      if (reading || !current()) return
      clearTimeout(nextPoll)
      reading = true
      setLoading(true)
      try {
        const bundle: Catalog['bundle'] = await (android
          ? main.getTopBundle(device.key)
          : main.getHarmonyWebviewBundle(device.key))
        if (!current()) return
        const pages: WebviewPage[] = bundle.pid
          ? await (android
            ? main.getWebviews(device.key, bundle.pid)
            : main.getWebviews(device.key, bundle.pid, bundle.generation))
          : []
        if (!current()) return
        const rows = toRows(pages)
        latestForeground.current = bundle
        setCatalog((previous) => {
          const sameProcess = previous.bundle.pid === bundle.pid && previous.bundle.generation === bundle.generation
          const selectedId = sameProcess && previous.selectedId !== undefined
            ? rows.find(({ id }) => id === previous.selectedId)?.id
            : undefined
          return { device, bundle, rows, selectedId }
        })
        setRead(true)
        setError(false)
      } catch {
        if (!current()) return
        latestForeground.current = emptyCatalog.bundle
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
      pollingSession.current = undefined
      refreshRef.current = undefined
      clearTimeout(nextPoll)
    }
  }, [connectKey, platform, active])

  const currentCatalog = active && catalog.device?.key === connectKey &&
    catalog.device?.platform === platform ? catalog : emptyCatalog
  const { bundle, rows, selectedId } = currentCatalog
  const query = filter.trim().toLowerCase()
  const visible = useMemo(() => {
    if (!query) return rows
    return rows.filter(({ titleText, url, type }) =>
      [titleText, url, type].some(text => String(text ?? '').toLowerCase().includes(query)),
    )
  }, [rows, query])
  const gridRows = useMemo(() => visible.map((row): [WebviewRow, { selectable: boolean }] =>
    [row, { selectable: row.id !== undefined }],
  ), [visible])
  const selection = selectedId === undefined ? undefined : visible.find((row) => row.id === selectedId)
  const canInspectHarmony = bundle.generation !== undefined &&
    harmonyInspector(selection?.id, selection?.desktopWebSocketDebuggerUrl)
  const browserUrl = selection && /^https?:\/\//i.test(selection.url)
    ? selection.url
    : undefined

  function select(id?: string) {
    setCatalog((current) =>
      current.selectedId === id ? current : { ...current, selectedId: id },
    )
  }

  async function inspect() {
    const session = pollingSession.current
    if (!session || !connectKey || !selection?.id || !actionIsCurrent()) return
    try {
      if (android) await main.inspectAndroidWebview(connectKey, bundle.pid, selection.id)
      else if (canInspectHarmony && bundle.generation !== undefined) {
        await main.inspectHarmonyWebview(connectKey, bundle.pid, selection.id, bundle.generation)
      }
    } catch {
      const foreground = latestForeground.current
      if (pollingSession.current === session && actionIsCurrent() &&
        foreground.pid === bundle.pid && foreground.generation === bundle.generation) setError(true)
    }
  }
  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    syncPageRows(surface)
    const changes = new window.MutationObserver(() => syncPageRows(surface))
    changes.observe(surface, { childList: true, subtree: true })
    return () => changes.disconnect()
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

  const emptyMessage = t(
    !connectKey
      ? 'targetNotConnected'
      : loading && !read
        ? 'workspaceLoading'
        : query && rows.length
          ? 'webviewNoResults'
          : android ? 'androidWebviewEmpty' : 'webviewEmpty',
  )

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
          onChange={event => setFilter(event.currentTarget.value)}
        />
        <span className={Style.bundle} data-bundle>
          {bundle.name}
        </span>
        <div className={Style.actions} role="group" aria-label={t('webview')}>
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
            disabled={!selection || (!android && !canInspectHarmony)}
            onClick={() => void inspect()}
          >
            {t('inspect')}
          </button>
          <button
            type="button"
            data-action="browser"
            disabled={!browserUrl}
            onClick={async () => {
              if (!browserUrl || !actionIsCurrent()) return
              try { await main.openExternal(browserUrl) }
              catch { if (actionIsCurrent()) notify(t('commonErr'), { icon: 'error' }) }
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
      <div className={Style.body} ref={surfaceRef} onKeyDown={navigatePageRows}>
        <UiDataGrid
          rowHeight={28}
          key={JSON.stringify([bundle.pid, bundle.generation])}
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
            {emptyMessage}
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
