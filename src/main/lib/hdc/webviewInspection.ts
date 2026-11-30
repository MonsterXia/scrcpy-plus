import type { AutomationContext } from '../../../common/automation/protocol'
import { checkContext } from '../../../common/automation/protocol'
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { automationHostEndpoint, automationShell } from '../hdc'
import { publicWebviewPage, readWebviewDom, webviewPages } from '../devices/webviewDom'
import type { WebviewPage } from '../devices/webviewDom'
import { reserveWebviewPort } from './base'
import { getTopBundle } from './bundle'
import { runHostCommand } from './hostCommand'
import { forward, listForwards, removeForward } from './port'
import { hasWebviewSocket, readWebviewTargets } from './webview'

async function withForegroundPages<T>(
  key: string, context: AutomationContext, read: (pages: WebviewPage[], port: number) => T | Promise<T>,
) {
  const endpoint = automationHostEndpoint()
  function scope(request: AutomationContext): DeviceOperationContext {
    return {
      ...request, deviceKey: key,
      shell: async command => {
        checkContext(request)
        const output = await automationShell(key, command, request)
        if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) throw new Error('Device query failed')
        return output
      },
      host: args => runHostCommand(endpoint, key, args, request),
    }
  }
  const device = scope(context)
  const { pid, name } = await getTopBundle(key, device)
  if (!Number.isSafeInteger(pid) || pid <= 0) return
  const sockets = await device.shell('cat /proc/net/unix')
  if (!/^Num\s+RefCount\s+Protocol\s+Flags\s+Type\s+St\s+Inode/m.test(sockets)) {
    throw new Error('HarmonyOS did not return a Unix socket list')
  }
  if (!hasWebviewSocket(sockets, pid, true)) return
  const remote = `localabstract:webview_devtools_remote_${pid}`
  const lease = await reserveWebviewPort()
  let requested = false, confirmed = false
  try {
    checkContext(context)
    requested = true
    await forward(key, lease.local, remote, device)
    confirmed = true
    checkContext(context)
    const targets = await readWebviewTargets(lease.port, context.signal)
    checkContext(context)
    const current = await getTopBundle(key, device)
    if (current.pid !== pid || current.name !== name) return
    checkContext(context)
    return await read(webviewPages(targets, pid), lease.port)
  } finally {
    try {
      if (requested) {
        // If registration was interrupted, the server may already own the
        // mapping. Reconcile only our exact device/local/remote tuple.
        const cleanup = scope({ ...context, deadline: Date.now() + 5000, signal: AbortSignal.timeout(5000) })
        if (confirmed || (await listForwards(key, cleanup)).some(row => row.local === lease.local && row.remote === remote)) {
          await removeForward(key, lease.local, remote, cleanup)
        }
      }
    } finally { lease.release() }
  }
}

export async function harmonyGetWebviews(key: string, context: AutomationContext) {
  return (await withForegroundPages(key, context, pages => pages.map(publicWebviewPage))) ?? []
}

export function harmonyReadWebviewDom(key: string, id: string, context: AutomationContext) {
  return withForegroundPages(key, context, (pages, port) => {
    const selected = pages.find(page => page.id === id)
    if (selected) return readWebviewDom(selected, port, context.signal)
  })
}
