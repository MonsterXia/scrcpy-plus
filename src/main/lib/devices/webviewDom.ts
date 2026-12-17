import type { Duplex } from 'node:stream'
import WebSocket from 'ws'
import { MAX_REQUEST_BYTES } from '../../../common/automation/protocol'

export interface WebviewPage {
  id: string
  title: string
  url: string
  type: 'page'
  pid: number
  path: string
}

export function webviewPages(list: unknown, pid: number): WebviewPage[] {
  if (!Array.isArray(list)) throw new Error('Invalid WebView target list')
  return list.flatMap(item => {
    if (item?.type !== 'page' || typeof item.id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(item.id) || typeof item.webSocketDebuggerUrl !== 'string') return []
    let advertised: URL
    try { advertised = new URL(item.webSocketDebuggerUrl) } catch { return [] }
    const path = `/devtools/page/${item.id}`
    if (advertised.protocol !== 'ws:' || advertised.pathname !== path || advertised.search || advertised.hash) return []
    // Use the advertised path only for validation. The device transport owns the address.
    return [{
      id: `${pid}:${item.id}`, pid, path, type: 'page',
      title: typeof item.title === 'string' ? item.title : '',
      url: typeof item.url === 'string' ? item.url : '',
    }]
  })
}

export function publicWebviewPage({ id, title, type, url }: WebviewPage) {
  return { id, type, title, url }
}

export function readWebviewDom(page: WebviewPage, endpoint: Duplex | number, signal: AbortSignal) {
  signal.throwIfAborted()
  // An Android connection is already open to the selected abstract socket.
  // Harmony provides a local port forwarded to the selected device and PID.
  const port = typeof endpoint === 'number' ? endpoint : 80
  const socket = new WebSocket(`ws://127.0.0.1:${port}${page.path}`, {
    ...(typeof endpoint === 'number' ? {} : { createConnection: () => endpoint }),
    followRedirects: false, perMessageDeflate: false, maxPayload: 8 * 1024 * 1024,
  })
  return new Promise<{ bytes: Buffer; truncated: boolean }>((resolve, reject) => {
    let expectedId = 1
    let remainingBytes = 16 * 1024 * 1024
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    socket.once('open', () => {
      try {
        signal.throwIfAborted()
        socket.send(JSON.stringify({ id: 1, method: 'DOM.getDocument', params: { depth: 0 } }))
      } catch (error) { reject(error) }
    })
    socket.on('error', reject)
    socket.once('close', () => reject(new Error('WebView debugger disconnected')))
    socket.on('message', (data: Buffer, binary: boolean) => {
      try {
        signal.throwIfAborted()
        remainingBytes -= data.length
        if (binary || remainingBytes < 0) throw new Error('Invalid or oversized WebView response')
        const message = JSON.parse(data.toString())
        if (message.id !== expectedId) return
        if (message.error) throw new Error('WebView DOM is unavailable')
        if (expectedId === 1) {
          const nodeId = message.result?.root?.nodeId
          if (!Number.isSafeInteger(nodeId) || nodeId < 1) throw new Error('Invalid WebView document')
          expectedId = 2
          socket.send(JSON.stringify({ id: 2, method: 'DOM.getOuterHTML', params: { nodeId } }))
          return
        }
        const html = message.result?.outerHTML
        if (typeof html !== 'string') throw new Error('Invalid WebView markup')
        const bytes = Buffer.from(html, 'utf8')
        let end = Math.min(bytes.length, MAX_REQUEST_BYTES)
        while ((bytes[end] & 0xc0) === 0x80) end--
        resolve({ bytes: bytes.subarray(0, end), truncated: end < bytes.length })
      } catch (error) { reject(error) }
    })
    socket.once('close', () => signal.removeEventListener('abort', cancel))
  }).finally(() => socket.terminate())
}
