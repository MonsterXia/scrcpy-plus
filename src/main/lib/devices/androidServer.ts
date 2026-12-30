import net from 'node:net'
import { Readable } from 'node:stream'
import { URL } from 'node:url'
import { AdbServerClient } from '@yume-chan/adb'
import { MaybeConsumable } from '@yume-chan/stream-extra'
import { isLocalAdbUsbSerial, sameAdbIdentity, type AdbIdentity } from './androidTarget'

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

type LocalDevice = AdbServerClient.Device & { brand?: string; wireless?: boolean; emulator?: boolean; ambiguous?: boolean }

// Only the ADB emulator serial identifies an AVD. A loopback TCP endpoint
// may be an unrelated forward. Never dial its port or the emulator console.
function emulatorSerial(serial: string) {
  return /^emulator-[1-9]\d{0,4}$/.test(serial) && Number(serial.slice(9)) <= 65535
}

// These are identifiers already reported by host:devices-l. Never resolve a
// service name, dial an endpoint or put a serial into a host service request.
function wirelessEndpoint(serial: string) {
  const service = /^(adb-[A-Za-z0-9_][A-Za-z0-9_-]{0,58}\._adb-tls-connect\._tcp)(?:\.local)?\.?$/.exec(serial)
  if (service) return service[1].toLowerCase()
  const match = /^(\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-fA-F:]{2,39}\]):([1-9]\d{0,4})$/.exec(serial)
  if (!match || Number(match[2]) > 65535) return
  const host = match[1]
  if (net.isIPv4(host)) {
    const first = Number(host.split('.')[0])
    if (first > 0 && first !== 127 && first < 224) return serial
    return
  }
  if (!net.isIPv6(host.slice(1, -1))) return
  const normalized = new URL('http://' + host).hostname
  if (normalized !== '[::]' && normalized !== '[::1]' && !/^\[(?:ff[0-9a-f]{2}:|::ffff:)/.test(normalized))
    return normalized + ':' + match[2]
}

// Tango's normal list omits unsupported states and the usb: marker. Account
// for conflicts across the full response before filtering selectable rows.
function parseLocalDevices(list: string): LocalDevice[] {
  const serials = new Map<string, number>()
  const transports = new Map<bigint, number>()
  const devices: LocalDevice[] = []
  for (const line of list.split(/\r?\n/)) {
    if (!line) continue
    const [serial, ...fields] = line.split(/ +/)
    const endpoint = wirelessEndpoint(serial)
    const identity = endpoint ?? serial
    serials.set(identity, (serials.get(identity) || 0) + 1)
    const ids = fields.filter(field => field.startsWith('transport_id:')).map(field => field.slice('transport_id:'.length))
    for (const id of ids) {
      if (!/^\d{1,20}$/.test(id)) continue
      const value = BigInt(id)
      transports.set(value, (transports.get(value) || 0) + 1)
    }
    if (ids.length !== 1 || !/^[1-9]\d{0,19}$/.test(ids[0]) || BigInt(ids[0]) > 0xffffffffffffffffn) continue
    const emulator = emulatorSerial(serial)
    if (endpoint || emulator ? fields.some(field => field.startsWith('usb:')) : !isLocalAdbUsbSerial(serial)) continue
    const [device] = AdbServerClient.parseDeviceList(line, ['device', 'unauthorized', 'offline'])
    if (device) devices.push(endpoint ? { ...device, wireless: true } : emulator ? { ...device, emulator: true } : device)
  }
  for (const device of devices) {
    const identity = wirelessEndpoint(device.serial) ?? device.serial
    if (serials.get(identity) !== 1 || transports.get(device.transportId) !== 1) device.ambiguous = true
  }
  return devices
}

class LocalAdbClient extends AdbServerClient {
  selected?: LocalDevice
  override async getDevices() {
    const connection = await this.createConnection('host:devices-l')
    try {
      const devices = parseLocalDevices(await connection.readString())
      // createAdb lists again after selecting the transport. Reject any
      // change before Tango can publish a client for this selection.
      const selected = this.selected
      if (selected && !devices.some(device => !device.ambiguous && device.state === 'device' &&
          device.serial === selected.serial && device.transportId === selected.transportId &&
          sameAdbIdentity(selected, device)))
        throw new Error('Local ADB transport changed')
      return devices
    } finally { await connection.dispose() }
  }
}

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
    const client = new LocalAdbClient(connector)
    const devices = await client.getDevices()
    if (!readBrands) return devices
    // A slow or unsupported shell must not hide an otherwise usable device.
    brandTimer = setTimeout(() => connector.close(), 500)
    await Promise.all(devices.map(async device => {
      const { serial, transportId, model } = device
      if (device.wireless || device.emulator || device.ambiguous || device.state !== 'device') return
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

// Keep a server socket across polls, even before a mirror opens. A restart
// may reuse both the console number and transport ID with identical metadata.
export async function watchEmulator(serial: string, transportId: bigint, identity: AdbIdentity,
  lost: () => void, connector = new LocalAdbConnector()) {
  const timer = setTimeout(() => connector.close(), 3000)
  const close = () => connector.close()
  try {
    const stream = await new LocalAdbClient(connector).createConnection('host:track-devices-l', { unref: true })
    const present = async () => parseLocalDevices(await stream.readString()).some(row =>
      row.emulator && row.serial === serial && row.transportId === transportId && row.state === 'device' &&
      !row.ambiguous && sameAdbIdentity(row, identity))
    if (!await present()) throw Error('Emulator changed')
    void (async () => {
      while (await present()) { /* keep watching this attachment */ }
    })().then(lost, lost).finally(close)
    return close
  } catch (error) { close(); throw error }
  finally { clearTimeout(timer) }
}

export async function connectLocalAdb(serial: string, connector = new LocalAdbConnector(),
  expectedTransportId?: bigint, temporary?: AdbIdentity, usb?: AdbIdentity, emulator = false) {
  if (temporary ? !(emulator ? emulatorSerial(serial) : wirelessEndpoint(serial)) || typeof expectedTransportId !== 'bigint' || expectedTransportId <= 0n
    : emulator || !isLocalAdbUsbSerial(serial)) { connector.close(); throw new Error('Invalid local ADB selection') }
  const client = new LocalAdbClient(connector)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([(async () => {
      const devices = await client.getDevices()
      const selected = devices.find(device => device.serial === serial && !!device.emulator === emulator &&
        !!device.wireless === (!!temporary && !emulator))
      if (!selected || selected.ambiguous || selected.state !== 'device')
        throw new Error('Selected device is unavailable in local ADB')
      const { transportId } = selected
      // Never retarget an earlier selection by serial, even when the outer
      // discovery found the same model and a single authorized device.
      const expected = temporary ?? usb
      if ((expectedTransportId !== undefined && transportId !== expectedTransportId) ||
          (expected && !sameAdbIdentity(expected, selected)))
        throw new Error('Local ADB transport changed')
      client.selected = selected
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
