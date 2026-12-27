import net from 'node:net'
import { Readable } from 'node:stream'
import { AdbServerClient } from '@yume-chan/adb'
import { MaybeConsumable } from '@yume-chan/stream-extra'

// Share an already-running local ADB server; never launch/kill it or reconnect
// its USB transport. Every socket below belongs exclusively to this client.
export class LocalAdbConnector implements AdbServerClient.ServerConnector {
  private sockets = new Set<net.Socket>()
  private stopped = false
  constructor(private port = 5037) {}
  async connect(options?: AdbServerClient.ServerConnectionOptions): Promise<AdbServerClient.ServerConnection> {
    if (this.stopped || options?.signal?.aborted) throw new Error('Local ADB connection closed')
    const socket = net.createConnection({ host: '127.0.0.1', port: this.port })
    this.sockets.add(socket)
    const abort = () => socket.destroy(new Error('Local ADB connection cancelled'))
    const closed = new Promise<undefined>(resolve => socket.once('close', () => {
      this.sockets.delete(socket); options?.signal?.removeEventListener('abort', abort); resolve(undefined)
    }))
    socket.on('error', () => {})
    options?.signal?.addEventListener('abort', abort)
    const timer = setTimeout(() => socket.destroy(new Error('Local ADB connection timed out')), 3000)
    try {
      await new Promise<void>((resolve, reject) => {
        const ended = () => reject(new Error('Local ADB connection closed'))
        socket.once('close', ended); socket.once('error', reject)
        socket.once('connect', () => { socket.removeListener('close', ended); resolve() })
      })
    } catch (error) { socket.destroy(); throw error }
    finally { clearTimeout(timer) }
    if (options?.unref) socket.unref()
    socket.setNoDelay(true)
    return {
      readable: Readable.toWeb(socket, { strategy: { highWaterMark: 256 * 1024, size: chunk => chunk.byteLength } }) as AdbServerClient.ServerConnection['readable'],
      writable: new MaybeConsumable.WritableStream<Uint8Array>({
        write: chunk => new Promise<void>((resolve, reject) => socket.write(chunk, error => error ? reject(error) : resolve())),
        close: () => { socket.destroy() }, abort: () => { socket.destroy() },
      }),
      closed,
      close: async () => { socket.destroy(); await closed },
    }
  }
  async addReverseTunnel(): Promise<string> { throw new Error('Local ADB reverse tunnels are unsupported') }
  async removeReverseTunnel(): Promise<void> { throw new Error('Local ADB reverse tunnels are unsupported') }
  async clearReverseTunnels(): Promise<void> { /* No reverse tunnels owned by this connector. */ }
  close() { this.stopped = true; for (const socket of this.sockets) socket.destroy() }
}

// devices-l reports a model (often just a product code), but no brand. Only
// query transports already authorized by the local server, never open USB.
async function readBrand(client: AdbServerClient, transportId: bigint) {
  const socket = await client.createDeviceConnection({ transportId }, 'shell:getprop ro.product.brand')
  try {
    const reader = socket.readable.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 256) return
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const brand = Buffer.concat(chunks).toString('utf8').trim()
    if (/^[\p{L}\p{N}][\p{L}\p{N} .&,'()+_-]*$/u.test(brand) && !/^(?:android|generic|unknown|null)$/i.test(brand)) return brand
  } finally { await socket.close() }
}

type LocalDevice = AdbServerClient.Device & { brand?: string }
// The workspace polls every five seconds. Retain successful reads only while
// the same serial and transport remain present and unambiguous.
let knownBrands = new Map<string, string>()

// Discovery is read-only and bounded, including when a server accepts sockets
// but never replies. A missing server is optional; direct USB remains usable.
export async function discoverLocalAdb(connector = new LocalAdbConnector(), readBrands = true) {
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; connector.close() }, 3000)
  const previous = knownBrands
  const current = new Map<string, string>()
  if (readBrands) knownBrands = current
  let brandTimer: ReturnType<typeof setTimeout> | undefined
  try {
    const client = new AdbServerClient(connector)
    const devices: LocalDevice[] = (await client.getDevices(['device', 'unauthorized', 'offline']))
      .filter(device => /^[a-zA-Z0-9_.-]{1,128}$/.test(device.serial) && !device.serial.includes('._tcp') && !/^emulator-\d+$/.test(device.serial))
    if (!readBrands) return devices
    const bySerial = Map.groupBy(devices, device => device.serial)
    const byTransport = Map.groupBy(devices, device => device.transportId)
    // A slow or unsupported shell must not hide an otherwise usable device.
    brandTimer = setTimeout(() => connector.close(), 500)
    await Promise.all(devices.map(async device => {
      const { serial, transportId, model } = device
      if (device.state !== 'device' || bySerial.get(serial)?.length !== 1 || byTransport.get(transportId)?.length !== 1) return
      const key = JSON.stringify([serial, String(transportId), model])
      const brand = previous.get(key) ?? await readBrand(client, transportId).catch(() => undefined)
      if (brand) {
        device.brand = brand
        current.set(key, brand)
      }
    }))
    return devices
  } catch (error) {
    if (timedOut) throw new Error('Local ADB discovery timed out')
    throw error
  } finally { clearTimeout(brandTimer); clearTimeout(timer); connector.close() }
}

export async function connectLocalAdb(serial: string, connector = new LocalAdbConnector(), expectedTransportId?: bigint) {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(serial)) { connector.close(); throw new Error('Invalid local ADB USB serial') }
  const client = new AdbServerClient(connector)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([(async () => {
      const devices = await client.getDevices(['device', 'unauthorized', 'offline'])
      const matches = devices.filter(device => device.serial === serial)
      if (matches.length !== 1 || matches[0].state !== 'device')
        throw new Error('Selected USB device is unavailable in local ADB')
      const { transportId } = matches[0]
      // Never retarget an earlier selection by serial, even when the outer
      // discovery found the same model and a single authorized device.
      if ((expectedTransportId !== undefined && transportId !== expectedTransportId) ||
          devices.filter(device => device.transportId === transportId).length !== 1)
        throw new Error('Local ADB transport changed')
      const adb = await client.createAdb({ transportId })
      if (adb.serial !== serial) { await adb.close(); throw new Error('Local ADB device identity changed') }
      const close = adb.close.bind(adb)
      adb.close = async () => { connector.close(); await close() }
      return adb
    })(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { connector.close(); reject(new Error('Local ADB setup timed out')) }, 8000)
    })])
  } catch (error) { connector.close(); throw error }
  finally { clearTimeout(timer) }
}
