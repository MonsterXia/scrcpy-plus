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
  if (!/^Num\s+RefCount\s+Protocol\s+Flags\s+Type\s+St\s+Inode/m.test(sockets)) {
    throw new Error('HarmonyOS did not return a Unix socket list')
  }
  if (!hasWebviewSocket(sockets, pid, true)) return
  const remote = 'localabstract:webview_devtools_remote_' + pid
  const lease = await reserveWebviewPort()
  let requested = false
  let confirmed = false
  let result: T | undefined
  try {
    check()
    requested = true
    try {
      await forward(key, lease.local, remote, device)
      confirmed = true
    } catch (error) {
      if (rejectedForward || (error instanceof AutomationFault && error.outcome === 'not-started')) {
        requested = false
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
  } catch (error) {
    check()
    throw error
  } finally {
    if (!requested || await cleanUp()) lease.release()
  }
  check()
  return result

  async function cleanUp() {
    // A replacement at the same address cannot establish ownership of our
    // old write. Keep the port reserved while the result is uncertain.
    if (!route.canCleanUp()) return false
    const cleanup: DeviceOperationContext = {
      ...device,
      deadline: Date.now() + 5000,
      signal: AbortSignal.any([route.authoritySignal, AbortSignal.timeout(5000)]),
      host: args => {
        if (!route.canCleanUp()) throw new Error('HDC endpoint changed during WebView cleanup')
        return runHostCommand(route.endpoint, key, args, cleanup)
      },
    }
    const present = (confirmed && !route.signal.aborted) ||
      (await listForwards(key, cleanup)).some(row => row.local === lease.local && row.remote === remote)
    if (present) await removeForward(key, lease.local, remote, cleanup)
    return present || confirmed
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
