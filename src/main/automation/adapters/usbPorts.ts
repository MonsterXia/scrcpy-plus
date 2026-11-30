import net from 'node:net'
import { randomUUID } from 'node:crypto'
import { Duplex } from 'node:stream'
import { AdbServerTransport, type Adb, type AdbSocket } from '@yume-chan/adb'
import type { ITarget } from '../../../common/types'
import { AutomationFault, checkContext, type AutomationContext } from '../../../common/automation/protocol'
import { acquireAndroidAdb } from '../../lib/devices/android'
import { onAndroidDisconnect } from '../../lib/devices/androidDisconnect'
import { waitForAndroidOperation } from '../../lib/devices/androidShell'
import { connectIos } from '../../lib/devices/ios-usbmux'
import type { TargetTools } from './harmonyTools'
import { waitForRead } from './waitForRead'

const loopback = '127.0.0.1'
type Direction = 'forward' | 'reverse'

function tcpPort(endpoint: unknown) {
  if (typeof endpoint !== 'string' || !/^tcp:[1-9][0-9]{0,4}$/.test(endpoint) || Number(endpoint.slice(4)) > 65535)
    throw new AutomationFault('INVALID_ARGUMENT', 'Expected a TCP endpoint such as tcp:8080 (1–65535)')
  return Number(endpoint.slice(4))
}

function adbStream(socket: AdbSocket) {
  const stream = Duplex.fromWeb(socket as unknown as Parameters<typeof Duplex.fromWeb>[0], { allowHalfOpen: true })
  stream.once('close', () => { void Promise.resolve(socket.close()).catch(() => {}) })
  return stream
}

// adbd sends length-prefixed text for list and FAIL, OKAY plus an optional
// allocated-port string for add. Bound each control socket separately from ADB.
async function reverseRequest(adb: Adb, command: string, opened = adb.createSocket('reverse:' + command)) {
  const signal = AbortSignal.timeout(5000)
  return waitForAndroidOperation(signal, async () => {
    const socket = await opened
    const close = () => { void Promise.resolve(socket.close()).catch(() => {}) }
    signal.addEventListener('abort', close, { once: true })
    const reader = socket.readable.getReader()
    try {
      signal.throwIfAborted()
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.length
        if (size > 65543) throw Error('Invalid ADB reverse response length')
        chunks.push(chunk.value)
      }
      return Buffer.concat(chunks).toString()
    } finally {
      reader.releaseLock()
      signal.removeEventListener('abort', close)
      close()
    }
  })
}

function responseText(reply: string) {
  if (!/^[a-fA-F0-9]{4}/.test(reply) || Buffer.byteLength(reply.slice(4)) !== parseInt(reply.slice(0, 4), 16))
    throw Error('Invalid ADB reverse response')
  return reply.slice(4)
}

async function reverseListeners(adb: Adb) {
  const table = responseText(await reverseRequest(adb, 'list-forward'))
  return table.trim().split('\n').filter(Boolean).flatMap(line => {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 3) throw Error('Invalid ADB reverse listener table')
    // adbd writes endpoint names verbatim. Unix socket names can contain
    // spaces, while our TCP listeners and private peers never do.
    return parts.length === 3 ? [{ listener: parts[1], peer: parts[2] }] : []
  })
}

function checkReverseReply(reply: string, remote?: number) {
  if (reply === 'OKAY' || (remote && reply.startsWith('OKAY') && responseText(reply.slice(4)) === String(remote))) return
  if (reply.startsWith('FAIL')) {
    const reason = responseText(reply.slice(4))
    if (/cannot (re)?bind/i.test(reason)) throw new AutomationFault('BUSY', 'Device loopback port is unavailable')
    throw new AutomationFault('UNAVAILABLE', 'ADB rejected the loopback reverse mapping')
  }
  throw Error('ADB reverse mapping acknowledgement is unknown')
}

class UsbPortMapping {
  private lifetime = new AbortController()
  private server?: net.Server
  private clients = new Set<Duplex>()
  private lease?: Awaited<ReturnType<typeof acquireAndroidAdb>>
  private unsubscribe?: () => void
  private transportLoss = new AbortController()
  private tunnel?: string
  private openingReverse?: Promise<AdbSocket>
  private reverseDispatched = false
  private setup?: Promise<void>
  private closing?: Promise<void>
  active = false
  get remoteOutcomeUnconfirmed() { return this.reverseDispatched }

  constructor(readonly target: ITarget, readonly direction: Direction, readonly local: number, readonly remote: number,
    private retired: () => void) {}

  start(context: AutomationContext) {
    this.setup = this.open(context)
    return this.setup
  }

  private async open(context: AutomationContext) {
    const signal = AbortSignal.any([context.signal, this.lifetime.signal, AbortSignal.timeout(Math.max(1, context.deadline - Date.now()))])
    signal.throwIfAborted()
    if (this.target.platform === 'android') {
      this.lease = await acquireAndroidAdb(this.target.key, signal)
      const { adb } = this.lease
      this.unsubscribe = onAndroidDisconnect(adb, () => {
        this.transportLoss.abort()
        void this.close().catch(() => {})
      })
    }
    signal.throwIfAborted()
    if (this.direction === 'forward') {
      const adb = this.lease?.adb
      await this.listen(this.local, client => this.bridge(client, async connectionSignal => adb
        ? adbStream(await adb.createSocket(`tcp:${this.remote}`))
        : connectIos(this.target.connectionId!, this.remote, connectionSignal)))
    } else {
      const adb = this.lease!.adb
      const relay = (client: Duplex) => this.bridge(client, async () => net.connect({ host: loopback, port: this.local, allowHalfOpen: true }))
      if (adb.transport instanceof AdbServerTransport) {
        // The shared ADB server opens the host connection. Our private
        // loopback listener gives this rule its own identity and sessions.
        let port = await this.listen(0, relay)
        if (port === this.local) {
          // A service may start on the requested host port after ports.add.
          // Hold the first bind while allocating another so the relay cannot
          // occupy its own destination and recursively connect to itself.
          const first = this.server!
          try { port = await this.listen(0, relay) }
          finally { await new Promise<void>(resolve => first.close(() => resolve())) }
        }
        this.tunnel = `tcp:${port}`
      } else {
        this.tunnel = await adb.transport.addReverseTunnel(socket => relay(adbStream(socket)), 'localabstract:scrcpy_plus_' + randomUUID())
      }
      signal.throwIfAborted()
      this.reverseDispatched = true
      const command = `forward:norebind:${this.deviceListener};${this.tunnel}`
      this.openingReverse = adb.createSocket('reverse:' + command)
      const reply = await reverseRequest(adb, command, this.openingReverse)
      if (reply.startsWith('FAIL')) {
        responseText(reply.slice(4))
        this.reverseDispatched = false
      }
      checkReverseReply(reply, this.remote)
    }
    signal.throwIfAborted()
    this.active = true
  }

  // On some Android versions bare tcp:PORT binds all device interfaces.
  private get deviceListener() { return `tcp:localhost:${this.remote}` }

  private ownedListener(list: Awaited<ReturnType<typeof reverseListeners>>) {
    // Newer adbd normalizes the loopback spec to tcp:PORT in its table.
    return list.find(({ listener, peer }) =>
      (listener === this.deviceListener || listener === 'tcp:' + this.remote) && peer === this.tunnel)?.listener
  }

  static async listed(entries: UsbPortMapping[]) {
    const active = entries.filter(entry => entry.active)
    if (!active.length || active[0].direction === 'forward') return active
    const listeners = await reverseListeners(active[0].lease!.adb)
    return active.filter(entry => {
      if (!entry.active || entry.ownedListener(listeners)) return entry.active
      // The external owner removed or replaced our rule. Release only our
      // local resources. Inventory never sends a mutation to the device.
      entry.reverseDispatched = false
      void entry.close().catch(() => {})
      return false
    })
  }

  private listen(port: number, accept: (client: net.Socket) => void): Promise<number> {
    const server = this.server = net.createServer({ allowHalfOpen: true }, accept)
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen({ host: loopback, port, exclusive: true }, () => {
        server.removeListener('error', reject)
        server.on('error', () => { void this.close().catch(() => {}) })
        resolve((server.address() as net.AddressInfo).port)
      })
    })
  }

  private bridge(client: Duplex, open: (signal: AbortSignal) => Promise<Duplex>) {
    client.on('error', () => { client.destroy() })
    if (!this.active) { client.destroy(); return }
    this.clients.add(client)
    const pending = new AbortController()
    let peer: Duplex | undefined
    client.once('close', () => {
      this.clients.delete(client)
      pending.abort()
      peer?.destroy()
    })
    const signal = AbortSignal.any([pending.signal, this.lifetime.signal, AbortSignal.timeout(10000)])
    // ADB may deliver a socket after the client or mapping has already closed.
    void waitForAndroidOperation(signal, async () => {
      const stream = await open(signal)
      stream.on('error', () => stream.destroy())
      if (signal.aborted) { stream.destroy(); return }
      peer = stream
      // usbmuxd hands back a regular net.Socket. Each TCP direction
      // finishes independently, including when the device sends FIN first.
      stream.allowHalfOpen = true
      stream.once('close', () => client.destroy())
      client.pipe(stream).pipe(client)
    }).catch(() => client.destroy())
  }

  close() {
    this.lifetime.abort()
    this.active = false
    for (const client of this.clients) client.destroy()
    this.closing ??= this.cleanup().catch(error => { this.closing = undefined; throw error })
    return this.closing
  }

  private async cleanup() {
    await this.setup?.catch(() => {})
    const adb = this.lease?.adb
    const transport = this.transportLoss.signal
    if (adb && this.reverseDispatched && !transport.aborted) {
      // Another ADB client may have changed this listener since we added it.
      // killforward takes only a listener name; verify our private peer first.
      // A shared ADB server may still be selecting the transport after the
      // caller's timeout. Do not inspect or release the relay ahead of it.
      try {
        await waitForAndroidOperation(transport, async () => {
          await this.openingReverse?.catch(() => {})
          transport.throwIfAborted()
          const owned = this.ownedListener(await reverseListeners(adb))
          transport.throwIfAborted()
          if (owned) checkReverseReply(await reverseRequest(adb, 'killforward:' + owned))
        })
      } catch (error) {
        // adbd retires this transport's listeners on disconnect. Local
        // resources still need releasing if that interrupts the lookup.
        if (!transport.aborted) throw error
      }
      this.reverseDispatched = false
    }
    if (this.server?.listening) await new Promise<void>(resolve => this.server!.close(() => resolve()))
    if (adb && this.tunnel && !(adb.transport instanceof AdbServerTransport)) await adb.transport.removeReverseTunnel(this.tunnel)
    this.unsubscribe?.()
    await this.lease?.release()
    this.retired()
  }
}

export function createUsbPorts() {
  const mappings = new Set<UsbPortMapping>()
  let disposed = false
  const tools: TargetTools = {}
  for (const action of ['list', 'add', 'remove'] as const) {
    tools['ports.' + action] = async (params, context, target) => {
      checkContext(context)
      if (disposed) throw new AutomationFault('UNAVAILABLE', 'USB port forwarding has stopped')
      if (target.transport !== 'usb' || (target.platform !== 'android' && target.platform !== 'ios'))
        throw new AutomationFault('UNSUPPORTED', 'Port mapping requires a USB device')
      if (target.state !== 'ready' || !target.connectionId || target.key !== target.platform + ':' + target.connectionId || params.device !== target.key)
        throw new AutomationFault('UNAVAILABLE', 'The selected USB device is unavailable')
      const direction = params.direction
      if (direction !== 'forward' && direction !== 'reverse') throw new AutomationFault('INVALID_ARGUMENT', 'Choose forward or reverse')
      if (target.platform === 'ios' && direction === 'reverse') throw new AutomationFault('UNSUPPORTED', 'USB iOS supports forward mappings only')
      const selected = [...mappings].filter(mapping => mapping.target.key === target.key && mapping.direction === direction)
      if (action === 'list') {
        const live = await waitForRead(context, () => UsbPortMapping.listed(selected))
        return live.map(({ local, remote }) => ({ local: 'tcp:' + local, remote: 'tcp:' + remote }))
      }
      const local = tcpPort(params.local), remote = tcpPort(params.remote)
      if (action === 'remove') {
        const owned = selected.find(entry => entry.local === local && entry.remote === remote)
        if (!owned) throw new AutomationFault('NOT_FOUND', 'No matching USB port mapping')
        try { await waitForRead(context, () => owned.close()) }
        catch { throw new AutomationFault('OUTCOME_UNKNOWN', 'USB port mapping removal is unconfirmed', 'unknown') }
      } else {
        if (selected.some(entry => direction === 'forward' ? entry.local === local : entry.remote === remote))
          throw new AutomationFault('BUSY', 'The selected listener is already reserved')
        const mapping = new UsbPortMapping(target, direction, local, remote, () => mappings.delete(mapping))
        mappings.add(mapping)
        try {
          await waitForRead(context, () => mapping.start(context))
        } catch (error) {
          // Closing waits for setup, including a late ADB acknowledgement.
          // Keep the listener reserved until the owned rule is confirmed gone.
          const cleanup = mapping.close()
          void cleanup.catch(() => {})
          if (mapping.remoteOutcomeUnconfirmed)
            throw new AutomationFault('OUTCOME_UNKNOWN', 'ADB reverse mapping completion is unconfirmed', 'unknown')
          if (error instanceof AutomationFault) throw error
          if ((error as NodeJS.ErrnoException)?.code === 'EADDRINUSE') throw new AutomationFault('BUSY', 'Host loopback port is in use')
          throw new AutomationFault('UNAVAILABLE', 'Could not establish the USB port mapping')
        }
      }
      return { completed: true }
    }
  }
  return {
    tools,
    reconcileIos(targets: ITarget[]) {
      const ready = new Set(targets.filter(target => target.transport === 'usb' && target.state === 'ready').map(target => target.key))
      for (const mapping of mappings) if (mapping.target.platform === 'ios' && !ready.has(mapping.target.key)) void mapping.close().catch(() => {})
    },
    async dispose() {
      disposed = true
      const results = await Promise.allSettled([...mappings].map(mapping =>
        waitForAndroidOperation(AbortSignal.timeout(12000), () => mapping.close())))
      const failed = results.find(result => result.status === 'rejected')
      if (failed) throw failed.reason
    },
  }
}
