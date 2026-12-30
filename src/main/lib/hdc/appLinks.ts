// SPDX-License-Identifier: MIT
import { DOMParser } from '@xmldom/xmldom'
import { setTimeout as delay } from 'node:timers/promises'
import { validLinkRequest, type LinkCapability, type LinkRequest, type LinkResult, type LinkTarget } from 'common/appLinks'
import { bindHdcRoute, HdcConnectionChanged } from './base'
import { getBundles } from './bundleList'
import { isHarmonyBundleName } from './bundleName'
import { readForegroundBundle } from './foregroundBundle'
import { dumpWindowHierarchy } from './uitest'

type Route = ReturnType<typeof bindHdcRoute>

async function capability(route: Route, signal: AbortSignal): Promise<LinkCapability> {
  const help = await route.shell('aa start -h', signal)
  if (!/(?:^|[\s[])-U\b/m.test(help)) return 'unavailable'
  return /(?:^|[\s[])-A\b/m.test(help) ? 'viewData' : 'uri'
}

export async function checkHarmonyLink(target: LinkTarget, cancel: AbortSignal): Promise<LinkCapability> {
  if (target?.platform !== 'harmony' || typeof target.key !== 'string' || !target.key ||
      !Number.isSafeInteger(target.connectionGeneration) || target.connectionGeneration < 1) return 'unavailable'
  try {
    const route = bindHdcRoute(target.key, target.connectionGeneration)
    return await capability(route, AbortSignal.any([cancel, route.signal, AbortSignal.timeout(5000)]))
  } catch (error) {
    return error instanceof HdcConnectionChanged ? 'disconnected' : 'unavailable'
  }
}

export async function checkHarmonyWorkflowLink(target: LinkTarget, app: string, web: boolean, signal: AbortSignal) {
  const mode = await checkHarmonyLink(target, signal)
  if (mode !== 'viewData' && (web || mode !== 'uri')) return false
  const route = bindHdcRoute(target.key, target.connectionGeneration)
  const names = await getBundles(target.key, true, undefined, command => route.shell(command, signal))
  return names.includes(app)
}

function classify(reply: string): Exclude<LinkResult['receipt'], 'unsent'> {
  const status = /\nSCRCPY_LINK_EXIT:(\d+)\s*$/.exec(reply)
  if (!status) return 'unknown'
  const message = reply.slice(0, status.index).trim()
  if (status[1] === '0' && /^start ability successfully\.?$/i.test(message)) return 'accepted'
  if (/\b10103101\b|no matching ability|failed to find a matching application/i.test(message)) return 'unmatched'
  if (/\b10106101\b/.test(message)) return 'unknown'
  return /^(error:|\[Fail\]|\[E\d+\])|permission denied|\b1010\d{4}\b/im.test(message) ? 'rejected' : 'unknown'
}

// Require explicit ownership on the node or an ancestor. Another window's
// text must not satisfy the assertion even when the expected app is resumed.
function matchesPage(xml: string, app: string, marker: string) {
  const invalid = (): never => { throw Error('Invalid layout') }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) invalid()
  const doc = new DOMParser({ onError: invalid }).parseFromString(xml, 'application/xml')
  for (const node of Array.from(doc.getElementsByTagName('*'))) {
    if (node.getAttribute('text') !== marker) continue
    const bounds = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(node.getAttribute('bounds') ?? '')
    if (!bounds || +bounds[3] <= Math.max(0, +bounds[1]) || +bounds[4] <= Math.max(0, +bounds[2])) continue
    let owned = false
    for (let current: typeof node | null = node; current; current = current.parentNode?.nodeType === 1
      ? current.parentNode as typeof node : null) {
      const bundle = current.getAttribute('bundleName')
      if ((bundle && bundle !== app) || ['visible', 'enabled', 'visibleToUser'].some(key =>
        current?.hasAttribute(key) && current.getAttribute(key) !== 'true') ||
        ['password', 'isPassword', 'incomplete', 'truncated'].some(key =>
          current?.hasAttribute(key) && current.getAttribute(key) !== 'false')) {
        owned = false
        break
      }
      if (bundle === app) owned = true
    }
    if (owned) return true
  }
  return false
}

async function waitForRead<T>(signal: AbortSignal, operation: () => Promise<T>) {
  const cancelled = Promise.withResolvers<never>()
  const abort = () => cancelled.reject(signal.reason)
  signal.throwIfAborted()
  signal.addEventListener('abort', abort, { once: true })
  try { return await Promise.race([operation(), cancelled.promise]) }
  finally { signal.removeEventListener('abort', abort) }
}

export async function openHarmonyLink(request: LinkRequest, cancel: AbortSignal, beforeDispatch?: () => void): Promise<LinkResult> {
  const { key, connectionGeneration, app, url, marker } = request
  let receipt: LinkResult['receipt'] = 'unsent'
  let foreground: string | undefined
  const expired = (): LinkResult => ({
    receipt, foreground, state: foreground && foreground !== app ? 'wrongApp' : 'timeout',
  })
  if (!validLinkRequest(request) || request.platform !== 'harmony' || !isHarmonyBundleName(app))
    return { receipt, state: 'unavailable' }
  const deadline = Date.now() + 15000
  const timeout = AbortSignal.timeout(15000)
  try {
    const route = bindHdcRoute(key, connectionGeneration)
    const signal = AbortSignal.any([cancel, timeout, route.signal])
    const read = (command: string) => route.shell(command, signal)
    const web = /^https?:/i.test(url)
    const mode = await capability(route, signal)
    if (mode === 'unavailable' || (web && mode !== 'viewData')) return { receipt, state: 'unavailable' }
    if (!(await getBundles(key, true, undefined, read)).includes(app)) return { receipt, state: 'unmatched' }
    route.assertCurrent()
    signal.throwIfAborted()
    // URI mode is implicit. The bundle is an assertion, not a routing hint.
    const action = web ? ' -A ohos.want.action.viewData' : ''
    const quoted = "'" + url.replaceAll("'", "'\"'\"'") + "'"
    const command = `aa start${action} -U ${quoted}; printf '\\nSCRCPY_LINK_EXIT:%s\\n' "$?"`
    const write = bindHdcRoute(key, connectionGeneration, () => {
      signal.throwIfAborted()
      beforeDispatch?.()
      receipt = 'unknown'
    })
    receipt = classify(await write.shell(command, signal, true))
    if (receipt === 'unknown') return { receipt, state: 'unavailable' }
    if (receipt !== 'accepted') return { receipt, state: receipt }
    while (Date.now() < deadline) {
      const before = await readForegroundBundle(read)
      // aa may acknowledge before the foreground switches. Keep observing
      // until the deadline, without reading any other app's layout.
      foreground = before.pid && before.name ? before.name : undefined
      if (foreground === app) {
        const xml = await dumpWindowHierarchy(key, {
          deviceKey: key, clientId: 'app-links', signal, deadline, shell: read,
          wait: operation => waitForRead(signal, operation),
        })
        route.assertCurrent()
        signal.throwIfAborted()
        if (matchesPage(xml, app, marker)) {
          const after = await readForegroundBundle(read)
          foreground = after.pid && after.name ? after.name : undefined
          if (after.name === app && after.pid === before.pid && Date.now() < deadline)
            return { receipt, state: 'matched', foreground }
        }
      }
      await delay(250, undefined, { signal })
    }
    return expired()
  } catch (error) {
    if (cancel.aborted) return { receipt, state: 'cancelled', foreground }
    if (error instanceof HdcConnectionChanged) return { receipt, state: 'disconnected' }
    return timeout.aborted ? expired() : { receipt, state: 'unavailable', foreground }
  }
}
