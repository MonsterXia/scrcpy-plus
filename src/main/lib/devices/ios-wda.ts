import http from 'node:http'
import { waitForSetup } from '../ios-provisioning/manager'
import { connectIos, currentIosGeneration } from './ios-usbmux'

const MAX_RESPONSE = 48 * 1024 * 1024
export interface WdaResponse { value: any; sessionId?: string | null }
export type WdaInputRead = (route: '/element/active' | '/wda/activeAppInfo' | '/rotation', signal: AbortSignal) => Promise<WdaResponse>
export class WdaRejected extends Error {}
export class WdaLinkRejected extends Error {}
export class WdaClient {
  private sessionCommands: Promise<unknown> = Promise.resolve()
  constructor(readonly udid: string, readonly startupGeneration?: number) {}
  // Leave the original client pinned, including any queued input or frame read.
  async cleanupConnection() {
    const generation = await currentIosGeneration('ios:' + this.udid)
    if (!generation) throw Error('USB connection unavailable for cleanup')
    return generation === this.startupGeneration ? this : new WdaClient(this.udid, generation)
  }
  // One USB socket per request. Neither HTTP redirects nor failed writes are retried.
  async request(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, signal?: AbortSignal, timeoutMs = 10000,
    onDispatch?: () => void, generation?: number, preflight?: (read: WdaInputRead) => Promise<void>): Promise<WdaResponse> {
    if (!/^\/[a-zA-Z0-9_/?=.-]*$/.test(path)) throw new Error('Invalid WDA route')
    const session = preflight && /^\/session\/[a-zA-Z0-9-]+(?=\/)/.exec(path)?.[0]
    if (preflight && !session) throw new Error('Invalid WDA input session')
    if (this.startupGeneration !== undefined) {
      if (generation !== undefined && generation !== this.startupGeneration) throw new Error('USB connection changed')
      generation = this.startupGeneration
    }
    if (!path.startsWith('/session/')) return this.exchange(method, path, body, signal, timeoutMs, onDispatch, generation)
    // The Runner executes session commands serially. Start the transport timeout
    // when this command can run, so a slow hierarchy does not disconnect a mirror.
    const work = this.sessionCommands.then(() => {
      signal?.throwIfAborted()
      // Keep the last input checks and the write in one queue slot. A slow
      // hierarchy read must not slip in between them or hold up a checked tap.
      const inspect = preflight && session ? () => preflight((route, caller) =>
        this.exchange('GET', session + route, undefined, caller, 2000, undefined, generation)) : undefined
      // Once XCTest starts snapshotting, closing its socket does not cancel the
      // device-side work. Let it drain while its caller can leave immediately.
      const hierarchy = method === 'GET' && path.endsWith('/source?format=json')
      return this.exchange(method, path, body, hierarchy ? undefined : signal, timeoutMs, onDispatch, generation, inspect)
    })
    this.sessionCommands = work.catch(() => {})
    return waitForSetup(work, signal)
  }
  private async exchange(method: 'GET' | 'POST' | 'DELETE', path: string, body: unknown, signal: AbortSignal | undefined,
    timeoutMs: number, onDispatch?: () => void, generation?: number, inspect?: () => Promise<void>): Promise<WdaResponse> {
    const controller = new AbortController()
    const abort = () => controller.abort(new Error('WDA request cancelled'))
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(() => controller.abort(new Error('WDA request timed out')), timeoutMs)
    const agent = new http.Agent({ keepAlive: false })
    let socket: Awaited<ReturnType<typeof connectIos>> | undefined
    try {
      socket = await connectIos(this.udid, 8100, controller.signal, generation)
      controller.signal.throwIfAborted()
      // A switch during USB setup must be visible to the final foreground
      // check. Until http.request owns this socket, handle disconnects here.
      if (inspect) {
        socket.once('error', abort)
        try {
          await inspect()
          controller.signal.throwIfAborted()
          if (!socket.writable) throw new Error('WDA input disconnected')
        } finally { socket.off('error', abort) }
      }
      const connected = socket
      agent.createConnection = () => connected
      const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
      if (bytes && bytes.length > 1024 * 1024) throw new Error('WDA request too large')
      return await new Promise<WdaResponse>((resolve, reject) => {
        const req = http.request({ hostname: 'localhost', port: 8100, agent, method, path, signal: controller.signal,
          headers: { connection: 'close', 'content-type': 'application/json', ...(bytes ? { 'content-length': bytes.length } : {}) } }, res => {
          let size = 0
          const chunks: Buffer[] = []
          const fail = (error: Error) => { res.destroy(); req.destroy(); reject(error) }
          if (Number(res.headers['content-length']) > MAX_RESPONSE) { fail(new Error('WDA response too large')); return }
          res.on('error', reject)
          res.on('aborted', () => reject(new Error('WDA response interrupted')))
          res.on('data', (chunk: Buffer) => {
            size += chunk.length
            if (size > MAX_RESPONSE) { fail(new Error('WDA response too large')); return }
            chunks.push(chunk)
          })
          res.on('end', () => {
            try {
              const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
              if (!result || typeof result !== 'object' || !Object.hasOwn(result, 'value')) throw new Error('Invalid WDA response')
              // Never keep an element or process arguments in the session
              // queue. Only the Runner's exact no-match proves no editor.
              const probe = method === 'GET' && /^\/session\/([a-zA-Z0-9-]+)\/(element\/active|wda\/activeAppInfo)$/.exec(path)
              if (probe) {
                if (result.sessionId !== probe[1]) throw new Error('WDA session changed')
                if (probe[2] === 'element/active') {
                  if (res.statusCode === 404 && result.value?.error === 'no such element') return resolve({ value: false })
                  if (res.statusCode === 200) return resolve({ value: true })
                } else if (res.statusCode === 200 && !result.value?.error) {
                  const { bundleId, pid } = result.value ?? {}
                  if (typeof bundleId !== 'string' || typeof pid !== 'number') throw new Error('Invalid WDA active application')
                  return resolve({ value: { bundleId, pid } })
                }
              }
              // FBResponseWithUnknownError has no traceback. Runner exceptions
              // use the same HTTP status and error code but include a traceback.
              if (method === 'POST' && /^\/session\/[\w-]+\/url$/.test(path) &&
                  result.sessionId === path.split('/')[2] && result.value?.traceback === '' &&
                  ((res.statusCode === 500 && result.value?.error === 'unknown error') ||
                   (res.statusCode === 400 && result.value?.error === 'invalid argument')))
                throw new WdaLinkRejected('WDA declined the link')
              if (res.statusCode === 404 && ['invalid session id', 'unknown command'].includes(result.value?.error))
                throw new WdaRejected(`WDA: ${result.value.error}`)
              if (res.statusCode !== 200) throw new Error(`WDA HTTP ${res.statusCode}`)
              if (result.value?.error) throw new Error(`WDA: ${String(result.value.error).slice(0, 100)}`)
              resolve(result)
            } catch (error) {
              reject(res.statusCode !== 200 && !(error instanceof WdaRejected || error instanceof WdaLinkRejected)
                ? new Error(`WDA HTTP ${res.statusCode}`) : error)
            }
          })
        })
        req.on('error', error => reject(controller.signal.aborted ? controller.signal.reason : error))
        controller.signal.throwIfAborted()
        onDispatch?.()
        req.end(bytes)
        connected.resume()
      })
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', abort)
      socket?.destroy(); agent.destroy()
    }
  }
}

export function pngSize(data: Uint8Array) {
  const bytes = Buffer.from(data)
  if (bytes.length < 45 || bytes.length > 32 * 1024 * 1024 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
    bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Invalid WDA PNG')
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  if (!width || !height || width > 16384 || height > 16384 || width * height > 40000000) throw new Error('Invalid WDA screenshot dimensions')
  return { width, height }
}
