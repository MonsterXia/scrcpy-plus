import type { AutomationContext } from '../../../common/automation/protocol'
import { AutomationFault, checkContext } from '../../../common/automation/protocol'
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { publicWebviewPage, readWebviewDom, webviewPages } from '../devices/webviewDom'
import type { WebviewPage } from '../devices/webviewDom'
import { bindHdcRoute, reserveWebviewPort } from './base'
import { getTopBundle } from './bundle'
import { runFiniteShell } from './finiteShell'
import { runHostCommand } from './hostCommand'
import { forward, listForwards, removeForward } from './port'
import { hasWebviewSocket, readWebviewTargets } from './webviewTargets'

type TemporaryForward = {
  route: ReturnType<typeof bindHdcRoute>
  lease: Awaited<ReturnType<typeof reserveWebviewPort>>
  confirmed: boolean
}
type ForwardSlot = { active: boolean; forward?: TemporaryForward }
const forwards = new Map<string, ForwardSlot>()

async function withForegroundPages<T>(
  key: string,
  context: AutomationContext,
  read: (pages: WebviewPage[], port: number, signal: AbortSignal) => T | Promise<T>,
) {
  const route = bindHdcRoute(key)
  const signal = AbortSignal.any([context.signal, route.signal])
  function check() {
    checkContext(context)
    route.assertCurrent()
  }
  let rejectedForward = false
  const device: DeviceOperationContext = {
    ...context, signal, deviceKey: key,
    shell: async command => {
      check()
      const output = await runFiniteShell(key, command, {
        ...route.endpoint, signal, timeoutMs: Math.max(1, context.deadline - Date.now()),
      })
      check()
      if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) throw new Error('Device query failed')
      return output
    },
    host: async args => {
      check()
      const output = await runHostCommand(route.endpoint, key, args, device)
      rejectedForward = /^\s*\[Fail\]/im.test(output)
      return output
    },
  }

  const { pid, name } = await getTopBundle(key, device)
  check()
  if (!Number.isSafeInteger(pid) || pid <= 0) return
  const sockets = await device.shell('cat /proc/net/unix')
  check()
  // Harmony kernels also label the Protocol and St columns Proto and State.
  if (!/^\s*Num\s+RefCount\s+(?:Protocol|Proto)\s+Flags\s+Type\s+(?:St|State)\s+Inode\s+Path\s*$/.test(sockets.split('\n', 1)[0])) {
    throw new Error('HarmonyOS did not return a Unix socket list')
  }
  if (!hasWebviewSocket(sockets, pid, true)) return
  const remote = 'localabstract:webview_devtools_remote_' + pid
  // A newly selected route can still address the same service and remote.
  const authority = JSON.stringify([route.endpoint.host, route.endpoint.port, key, remote])
  const slot: ForwardSlot = forwards.get(authority) ?? { active: false }
  if (slot.active) throw new AutomationFault('BUSY', 'A WebView forward is already in use')
  slot.active = true
  forwards.set(authority, slot)

  let result: T | undefined
  try {
    if (slot.forward) {
      if (!await cleanUp(slot.forward, false)) {
        throw new AutomationFault('BUSY', 'The previous WebView forward is awaiting confirmation')
      }
      release(slot.forward)
    }
    check()
    const lease = await reserveWebviewPort()
    const temporary = { route, lease, confirmed: false }
    try {
      check()
      slot.forward = temporary
      try {
        await forward(key, lease.local, remote, device)
        temporary.confirmed = true
      } catch (error) {
        if (rejectedForward || (error instanceof AutomationFault && error.outcome === 'not-started')) {
          slot.forward = undefined
        }
        throw error
      }
      check()
      const targets = await readWebviewTargets(lease.port, signal)
      check()
      const current = await getTopBundle(key, device)
      check()
      if (current.pid === pid && current.name === name) {
        result = await read(webviewPages(targets, pid), lease.port, signal)
      }
      check()
    } finally {
      if (!slot.forward || await cleanUp(temporary, true)) release(temporary)
    }
  } catch (error) {
    check()
    throw error
  } finally {
    slot.active = false
    if (!slot.forward) forwards.delete(authority)
  }
  check()
  return result

  function release(temporary: TemporaryForward) {
    temporary.lease.release()
    slot.forward = undefined
  }

  async function cleanUp(temporary: TemporaryForward, justUsed: boolean) {
    const { route: owner, lease } = temporary
    if (owner.daemonReplaced?.()) return true
    // A replacement at the same address cannot establish ownership of our
    // old write. Keep the port reserved while the result is uncertain.
    if (!owner.canCleanUp()) return false
    const cleanup: DeviceOperationContext = {
      ...device,
      deadline: Date.now() + 5000,
      signal: AbortSignal.any([owner.authoritySignal, AbortSignal.timeout(5000)]),
      host: args => {
        if (!owner.canCleanUp()) throw new Error('HDC endpoint changed during WebView cleanup')
        return runHostCommand(owner.endpoint, key, args, cleanup)
      },
    }
    let present = justUsed && temporary.confirmed && !owner.signal.aborted
    if (!present) {
      // An unavailable or truncated inventory cannot settle an old write.
      // Preserve the original failure and keep this lease reserved for retry.
      const rows = await listForwards(key, cleanup).catch(() => undefined)
      if (!rows) return false
      present = rows.some(row => row.local === lease.local && row.remote === remote)
    }
    if (!owner.canCleanUp()) return false
    if (present) {
      temporary.confirmed = true
      await removeForward(key, lease.local, remote, cleanup)
    }
    // An empty inventory only settles a forward that was previously confirmed.
    return temporary.confirmed && owner.canCleanUp()
  }
}

export async function harmonyGetWebviews(key: string, context: AutomationContext) {
  return (await withForegroundPages(key, context, pages => pages.map(publicWebviewPage))) ?? []
}

export function harmonyReadWebviewDom(key: string, id: string, context: AutomationContext) {
  return withForegroundPages(key, context, (pages, port, signal) => {
    const selected = pages.find(page => page.id === id)
    if (selected) return readWebviewDom(selected, port, signal)
  })
}
