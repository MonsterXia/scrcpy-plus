// SPDX-License-Identifier: MIT
import { AdbServerClient } from '@yume-chan/adb'
import { androidEndpoint } from '../../../common/androidEndpoint'
import type { ITarget, WirelessAndroidPairResult, WirelessAndroidResult } from 'common/types'
import { registerHarmonyToolHandler, type ToolDocument } from '../hdc/toolDocument'
import { isCurrentTemporaryAndroid } from './android'
import { LocalAdbConnector, wirelessEndpoint } from './androidServer'

type Refresh = (signal: AbortSignal) => Promise<ITarget[]>

// ADB owns the resulting connection. On timeout or document loss, close only
// this host request. Do not retry or disconnect a possibly shared transport.
export async function connectEndpoint(address: string, port: string, signal: AbortSignal, refresh: Refresh,
  connector = new LocalAdbConnector()): Promise<WirelessAndroidResult> {
  const endpoint = androidEndpoint(address, port)
  if (!endpoint) return { status: 'invalid' }
  const cancel = () => connector.close()
  const timer = setTimeout(cancel, 10000)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    await new AdbServerClient(connector).wireless.connect(endpoint)
  } catch (error) {
    if (error instanceof AdbServerClient.UnauthorizedError) return { status: 'unpaired' }
    if (error instanceof AdbServerClient.NetworkError) return { status: 'failed' }
    if (!(error instanceof AdbServerClient.AlreadyConnectedError)) return { status: 'unavailable' }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    connector.close()
  }

  // The command reply alone cannot identify a selectable row. Never guess
  // from the model, a new USB serial or a newly appeared mDNS service.
  try {
    signal.throwIfAborted()
    const rows = (await refresh(signal)).filter(row => row.platform === 'android' &&
      row.transport === 'network' && row.connectionId && wirelessEndpoint(row.connectionId) === endpoint)
    const row = rows[0]
    if (rows.length > 1 || row?.ambiguousIdentity) return { status: 'ambiguous' }
    if (row?.state === 'unauthorized') return { status: 'unpaired' }
    if (row?.state !== 'ready' || !row.androidAttachment || signal.aborted ||
        !await isCurrentTemporaryAndroid(row.key, row.androidAttachment) || signal.aborted) return { status: 'pending' }
    return { status: 'connected', key: row.key, attachment: row.androidAttachment }
  } catch { return { status: 'pending' } }
}

// An OKAY envelope can still contain a length-prefixed "Failed: ...".
// Tango's wireless.pair ignores that text. Only accept explicit success for
// this endpoint. Never return or log the host's message, errors or request.
async function pairEndpoint(address: string, port: string, code: string, signal: AbortSignal):
  Promise<WirelessAndroidPairResult> {
  const endpoint = androidEndpoint(address, port)
  if (!endpoint || typeof code !== 'string' || !/^\d{6}$/.test(code)) return { status: 'invalid' }
  if (signal.aborted) return { status: 'cancelled' }
  const connector = new LocalAdbConnector()
  const stop = () => connector.close()
  const timer = setTimeout(stop, 20000)
  signal.addEventListener('abort', stop, { once: true })
  let acknowledged = false
  try {
    const stream = await new AdbServerClient(connector).createConnection('host:pair:' + code + ':' + endpoint)
    acknowledged = true
    try {
      const header = Buffer.from(await stream.readExactly(4)).toString()
      if (!/^[0-9a-fA-F]{4}$/.test(header)) return { status: 'failed' }
      const length = parseInt(header, 16)
      if (!length || length > 1024) return { status: 'failed' }
      const result = Buffer.from(await stream.readExactly(length)).toString()
      const prefix = 'Successfully paired to ' + endpoint
      const success = result.startsWith(prefix) && /^ \[guid=[\w.:-]+\]$/.test(result.slice(prefix.length))
      return { status: success ? 'paired' : 'failed' }
    } finally { await stream.dispose() }
  } catch { return { status: acknowledged ? 'failed' : 'unavailable' } }
  finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    connector.close()
  }
}

export function registerAndroidWireless(refresh: Refresh) {
  let pairing: { owner: ToolDocument; id: string; controller: AbortController } | undefined
  let active = false
  registerHarmonyToolHandler('pairWirelessAndroid', async (owner: ToolDocument, address: string, port: string,
    code: string, id: string): Promise<WirelessAndroidPairResult> => {
    if (active || pairing) return { status: 'busy' }
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id)) return { status: 'invalid' }
    const controller = new AbortController()
    const signal = AbortSignal.any([owner.signal, controller.signal])
    pairing = { owner, id, controller }
    try {
      const result = await pairEndpoint(address, port, code, signal)
      return signal.aborted ? { status: 'cancelled' } : result
    } finally { pairing = undefined }
  })
  registerHarmonyToolHandler('cancelWirelessAndroidPair', (owner: ToolDocument, id: string) => {
    if (pairing && pairing.owner === owner && pairing.id === id) pairing.controller.abort()
  })
  registerHarmonyToolHandler('connectWirelessAndroid', async (owner: ToolDocument, address: string, port: string):
    Promise<WirelessAndroidResult> => {
    if (active || pairing) return { status: 'pending' }
    active = true
    try { return await connectEndpoint(address, port, owner.signal, refresh) }
    finally { active = false }
  })
}
