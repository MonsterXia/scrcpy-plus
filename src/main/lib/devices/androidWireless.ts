// SPDX-License-Identifier: MIT
import { AdbServerClient } from '@yume-chan/adb'
import { androidEndpoint } from '../../../common/androidEndpoint'
import type { ITarget, WirelessAndroidResult } from 'common/types'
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

export function registerAndroidWireless(refresh: Refresh) {
  let active = false
  registerHarmonyToolHandler('connectWirelessAndroid', async (owner: ToolDocument, address: string, port: string):
    Promise<WirelessAndroidResult> => {
    if (active) return { status: 'pending' }
    active = true
    try { return await connectEndpoint(address, port, owner.signal, refresh) }
    finally { active = false }
  })
}
