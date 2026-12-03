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

async function discoverDesktopTargets(device: string, pid: number) {
  const sockets = await shell(device, 'cat /proc/net/unix')
  if (!hasWebviewSocket(sockets, pid)) return []
  const port = await forwardTcp(device, `localabstract:webview_devtools_remote_${pid}`)
  // The GUI inspector may reuse this forward after discovery; desktop
  // polling does not take over ownership of an automation port lease.
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), DISCOVERY_TIMEOUT_MS)
  try {
    return await readWebviewTargets(port, deadline.signal)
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
