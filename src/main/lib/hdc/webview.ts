import axios from 'axios'
import { shell, forwardTcp } from './base'
import { handleEvent } from 'share/main/lib/util'
import type { IpcGetWebviews } from 'common/types'

const IPC_CHANNEL = 'getWebviews'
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

async function discoverDesktopTargets(device: string, pid: number) {
  const sockets = await shell(device, 'cat /proc/net/unix')
  if (!hasWebviewSocket(sockets, pid)) return []
  const port = await forwardTcp(device, `localabstract:webview_devtools_remote_${pid}`)
  // The GUI inspector may reuse this forward after discovery; desktop
  // polling does not take over ownership of an automation port lease.
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), DISCOVERY_TIMEOUT_MS)
  try {
    const pages = await readWebviewTargets(port, deadline.signal)
    // The advertised address can describe the device's endpoint. Only the
    // desktop forward owns the local inspector's host and port.
    return pages.map((page) => ({
      ...page,
      desktopWebSocketDebuggerUrl: bindDesktopPageSocket(page.id, page.webSocketDebuggerUrl, port),
    }))
  } finally {
    clearTimeout(timer)
  }
}

export function init() {
  type Discovery = ReturnType<IpcGetWebviews>
  const devices = new Map<string, Map<number, Discovery>>()
  const lookup: IpcGetWebviews = (device, pid) => {
    if (!Number.isSafeInteger(pid) || pid <= 0) return Promise.resolve([])
    let pending = devices.get(device)
    if (!pending) devices.set(device, pending = new Map())
    const byPid = pending
    const existing = byPid.get(pid)
    if (existing) return existing
    const request = discoverDesktopTargets(device, pid).finally(() => {
      byPid.delete(pid)
      if (byPid.size === 0) devices.delete(device)
    })
    byPid.set(pid, request)
    return request
  }
  handleEvent(IPC_CHANNEL, lookup)
}
