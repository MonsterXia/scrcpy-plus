import type { WdaClient } from '../devices/ios-wda'
import { ownershipRunner } from '../devices/ios-ownership'

export interface Occupant { runnerId: string; sessionId: string }

export async function readOccupant(client: WdaClient, bundleId: string, signal: AbortSignal): Promise<Occupant | undefined> {
  const status = await client.request('GET', '/status', undefined, signal, 5000).catch(() => {
    signal.throwIfAborted()
    throw Error('release-unavailable')
  })
  if (status.value?.ready !== true || status.value.scrcpyPlusBundleId !== bundleId) throw Error('runner-mismatch')
  let runnerId: string
  try { runnerId = ownershipRunner(status) } catch { throw Error('runner-mismatch') }
  if (status.sessionId == null) return
  if (typeof status.sessionId !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(status.sessionId)) throw Error('status-unknown')
  return { runnerId, sessionId: status.sessionId }
}

export async function releaseOccupant(client: WdaClient, bundleId: string, expected: Occupant, signal: AbortSignal) {
  const current = await readOccupant(client, bundleId, signal)
  if (!current) return
  if (current.runnerId !== expected.runnerId || current.sessionId !== expected.sessionId) throw Error('session-changed')
  signal.throwIfAborted()
  // Status and DELETE are standalone WDA routes. Keep the session identity for
  // a guarded restart if the serial automation queue itself has stopped responding.
  try { await client.request('GET', '/session/' + current.sessionId + '/wda/screen', undefined, signal, 5000) }
  catch {
    signal.throwIfAborted()
    const latest = await readOccupant(client, bundleId, signal)
    if (!latest) return
    throw Error(latest.runnerId === current.runnerId && latest.sessionId === current.sessionId ? 'release-failed' : 'session-changed')
  }
  // A lost reply can still mean success. Check the device before reporting the result.
  await client.request('DELETE', '/session/' + current.sessionId, undefined, signal).catch(() => {})
  signal.throwIfAborted()
  const after = await readOccupant(client, bundleId, signal)
  if (after) throw Error(after.sessionId === current.sessionId && after.runnerId === current.runnerId ? 'release-failed' : 'session-changed')
}
