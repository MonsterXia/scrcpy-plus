import axios from 'axios'
import { bindHdcRoute } from './base'
import { parseForegroundBundle } from './foregroundBundle'
import { handleEvent } from 'share/main/lib/util'
import { create } from 'share/main/lib/window'
import type { IpcGetHarmonyWebviewBundle, IpcGetWebviews, IpcInspectHarmonyWebview } from 'common/types'

const DISCOVERY_TIMEOUT_MS = 5000

export function hasWebviewSocket(list: string, pid: number, listeningOnly = false) {
  // /proc/net/unix: Num RefCount Protocol Flags Type St Inode Path.
  return list.split('\n').some(line => {
    const fields = line.trim().split(/\s+/)
    return fields.length === 8 && /^[\da-f]+:$/i.test(fields[0]) &&
      fields.slice(1, 6).every(value => /^[\da-f]+$/i.test(value)) &&
      (!listeningOnly || (/^0+$/.test(fields[2]) && /^0*10000$/.test(fields[3]) &&
        /^0*1$/.test(fields[4]) && /^0*1$/.test(fields[5]))) &&
      /^\d+$/.test(fields[6]) && fields[7] === `@webview_devtools_remote_${pid}`
  })
}

export async function readWebviewTargets(port: number, signal: AbortSignal) {
  const { data } = await axios.get(`http://127.0.0.1:${port}/json`, {
    signal, proxy: false, maxRedirects: 0, maxContentLength: 2 * 1024 * 1024,
    responseType: 'json', transitional: { silentJSONParsing: false },
  })
  if (!Array.isArray(data) || !data.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error('Invalid WebView target list')
  }
  return data
}

function bindDesktopPageSocket(id: unknown, advertised: unknown, port: number): string | null {
  if (typeof id !== 'string' || typeof advertised !== 'string' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  const page = /^ws:\/\/(?:localhost|127\.0\.0\.1)(?::([0-9]{1,5}))?\/devtools\/page\/([A-Za-z0-9_-]+)$/.exec(advertised)
  if (!page || page[0] !== advertised || page[2] !== id) return null
  if (page[1] !== undefined && (Number(page[1]) === 0 || Number(page[1]) > 65535)) return null
  return `ws://127.0.0.1:${port}/devtools/page/${id}`
}

type HdcRoute = ReturnType<typeof bindHdcRoute>

async function discoverDesktopTargets(route: HdcRoute, pid: number) {
  const sockets = await route.shell('cat /proc/net/unix')
  route.assertCurrent()
  if (!hasWebviewSocket(sockets, pid)) return []
  const port = await route.forward('localabstract:webview_devtools_remote_' + pid)
  route.assertCurrent()
  const signal = AbortSignal.any([route.signal, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)])
  const pages = await readWebviewTargets(port, signal)
  route.assertCurrent()
  // The local forward supplies the authority for the desktop inspector.
  return pages.map(page => ({
    ...page,
    desktopWebSocketDebuggerUrl: bindDesktopPageSocket(page.id, page.webSocketDebuggerUrl, port),
  }))
}

async function foreground(route: HdcRoute) {
  const output = await route.shell('aa dump -a')
  route.assertCurrent()
  return parseForegroundBundle(output)
}

export function init() {
  type Discovery = ReturnType<typeof discoverDesktopTargets>
  const pending = new Map<string, Discovery>()
  function discover(route: HdcRoute, device: string, pid: number) {
    const key = JSON.stringify([route.generation, device, pid])
    const current = pending.get(key)
    if (current) return current
    const request = discoverDesktopTargets(route, pid).finally(() => pending.delete(key))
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
    const pages = (await discover(route, device, pid)).filter(page => page.id === id)
    const address = pages.length === 1 && pages[0].desktopWebSocketDebuggerUrl
    if (!address) throw new Error('The selected Harmony WebView is unavailable')
    const after = await foreground(route)
    route.assertCurrent()
    if (after.pid !== before.pid || after.name !== before.name) {
      throw new Error('The selected Harmony WebView is unavailable')
    }
    const win = create({ name: 'devtools', preload: false, customTitlebar: false, menu: false })
    const close = () => { if (!win.isDestroyed()) win.destroy() }
    route.signal.addEventListener('abort', close, { once: true })
    win.once('closed', () => route.signal.removeEventListener('abort', close))
    try {
      route.assertCurrent()
      await win.loadURL('devtools://devtools/bundled/inspector.html?ws=' + address.slice('ws://'.length))
      route.assertCurrent()
    } catch (error) {
      close()
      throw error
    }
  }

  handleEvent('getHarmonyWebviewBundle', getBundle)
  handleEvent('getWebviews', lookup)
  handleEvent('inspectHarmonyWebview', inspect)
}
