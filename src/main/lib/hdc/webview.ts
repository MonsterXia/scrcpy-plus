import singleton from 'licia/singleton'
import axios from 'axios'
import { shell, forwardTcp } from './base'
import { handleEvent } from 'share/main/lib/util'
import { IpcGetWebviews } from 'common/types'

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

const getWebviews: IpcGetWebviews = singleton(
  async (connectKey, pid) => {
    if (!Number.isSafeInteger(pid) || pid <= 0) return []
    const result = await shell(connectKey, 'cat /proc/net/unix')
    if (!hasWebviewSocket(result, pid)) return []
    const port = await forwardTcp(connectKey, `localabstract:webview_devtools_remote_${pid}`)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try { return await readWebviewTargets(port, controller.signal) }
    finally { clearTimeout(timer) }
  },
  (connectKey, pid) => JSON.stringify([connectKey, pid])
)

export function init() {
  handleEvent('getWebviews', getWebviews)
}
