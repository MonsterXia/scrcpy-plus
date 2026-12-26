import { hasWebviewSocket, readWebviewTargets } from './webviewTargets'
import { bindHdcRoute } from './base'
import { readForegroundBundle } from './foregroundBundle'
import { handleEvent } from 'share/main/lib/util'
import { create } from 'share/main/lib/window'
import type { IpcGetHarmonyWebviewBundle, IpcGetWebviews, IpcInspectHarmonyWebview } from 'common/types'

const DISCOVERY_TIMEOUT_MS = 5000

function bindDesktopPageSocket(id: unknown, advertised: unknown, port: number): string | null {
  if (typeof id !== 'string' || typeof advertised !== 'string' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  const page = /^ws:\/\/(?:localhost|127\.0\.0\.1)(?::([0-9]{1,5}))?\/devtools\/page\/([A-Za-z0-9_-]+)$/.exec(advertised)
  if (!page || page[0] !== advertised || page[2] !== id) return null
  if (page[1] !== undefined && (Number(page[1]) === 0 || Number(page[1]) > 65535)) return null
  return `ws://127.0.0.1:${port}/devtools/page/${id}`
}

type HdcRoute = ReturnType<typeof bindHdcRoute>

async function untilRouteRetires<T>(route: HdcRoute, read: () => Promise<T>) {
  const { signal } = route
  signal.throwIfAborted()
  const retired = Promise.withResolvers<never>()
  const cancel = () => retired.reject(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    // Observe the transport even after retirement so a late rejection is handled.
    return await Promise.race([read(), retired.promise])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

async function discoverDesktopTargets(route: HdcRoute, pid: number) {
  const sockets = await untilRouteRetires(route, () => route.shell('cat /proc/net/unix'))
  route.assertCurrent()
  if (!hasWebviewSocket(sockets, pid)) return { pages: [], release: async () => {} }
  const pending = route.forward('localabstract:webview_devtools_remote_' + pid)
  const lease = await untilRouteRetires(route, () => pending).catch(error => {
    void pending.then(lease => lease.release()).catch(() => {})
    throw error
  })
  try {
    route.assertCurrent()
    const signal = AbortSignal.any([route.signal, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)])
    const pages = await readWebviewTargets(lease.port, signal)
    route.assertCurrent()
    return { pages: pages.map(page => ({
      ...page,
      desktopWebSocketDebuggerUrl: bindDesktopPageSocket(page.id, page.webSocketDebuggerUrl, lease.port),
    })), release: lease.release }
  } catch (error) {
    await lease.release().catch(() => {})
    throw error
  }
}

async function foreground(route: HdcRoute) {
  return readForegroundBundle(async command => {
    const output = await untilRouteRetires(route, () => route.shell(command))
    route.assertCurrent()
    return output
  })
}

export function init() {
  type Discovery = Promise<Awaited<ReturnType<typeof discoverDesktopTargets>>['pages']>
  const pending = new Map<string, Discovery>()
  function discover(route: HdcRoute, device: string, pid: number) {
    const key = JSON.stringify([route.generation, device, pid])
    const current = pending.get(key)
    if (current) return current
    const request = discoverDesktopTargets(route, pid).then(async result => {
      await result.release()
      return result.pages
    }).finally(() => pending.delete(key))
    pending.set(key, request)
    return request
  }

  function selectedRoute(device: string, generation?: number) {
    const route = bindHdcRoute(device)
    if (generation !== undefined && route.generation !== generation) throw new Error('HDC endpoint changed')
    return route
  }

  const getBundle: IpcGetHarmonyWebviewBundle = async device => {
    const route = selectedRoute(device)
    const bundle = await foreground(route)
    route.assertCurrent()
    return { ...bundle, generation: route.generation }
  }

  const lookup: IpcGetWebviews = async (device, pid, generation) => {
    if (!Number.isSafeInteger(pid) || pid <= 0) return []
    const route = selectedRoute(device, generation)
    const pages = await discover(route, device, pid)
    route.assertCurrent()
    return pages
  }

  const inspect: IpcInspectHarmonyWebview = async (device, pid, id, generation) => {
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(generation) ||
        typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new Error('Invalid Harmony WebView selection')
    }
    const route = selectedRoute(device, generation)
    const before = await foreground(route)
    if (before.pid !== pid) throw new Error('The selected Harmony WebView is unavailable')
    const { pages, release } = await discoverDesktopTargets(route, pid)
    let handedOff = false
    try {
      const matches = pages.filter(page => page.id === id)
      const address = matches.length === 1 && matches[0].desktopWebSocketDebuggerUrl
      if (!address) throw new Error('The selected Harmony WebView is unavailable')
      const after = await foreground(route)
      route.assertCurrent()
      if (after.pid !== before.pid || after.name !== before.name) throw new Error('The selected Harmony WebView is unavailable')
      const win = create({ name: 'devtools', preload: false, customTitlebar: false, menu: false })
      const close = () => { if (!win.isDestroyed()) win.destroy() }
      route.signal.addEventListener('abort', close, { once: true })
      win.once('closed', () => {
        route.signal.removeEventListener('abort', close)
        void release().catch(error => console.warn('Harmony WebView forward cleanup failed', error))
      })
      handedOff = true
      try {
        route.assertCurrent()
        await win.loadURL('devtools://devtools/bundled/inspector.html?ws=' + address.slice('ws://'.length))
        route.assertCurrent()
      } catch (error) {
        close()
        throw error
      }
    } finally {
      if (!handedOff) await release().catch(() => {})
    }
  }

  handleEvent('getHarmonyWebviewBundle', getBundle)
  handleEvent('getWebviews', lookup)
  handleEvent('inspectHarmonyWebview', inspect)
}
