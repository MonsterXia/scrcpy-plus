// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { type LinkRequest, type LinkResult, previewLink } from '../../../common/appLinks'
import { parseIosLayout } from './ios-layout'
import { WdaLinkRejected } from './ios-wda'

export type IosLinkSend = (
  method: 'GET' | 'POST', path: string, body?: unknown, onDispatch?: () => void,
) => Promise<unknown>

const browsers = new Set([
  'com.apple.mobilesafari', 'com.google.chrome.ios', 'org.mozilla.ios.Firefox',
  'com.microsoft.msedge', 'com.duckduckgo.mobile.ios',
])

function bundleId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9.-]{0,254}$/i.test(value)
}

async function activeApp(send: IosLinkSend, signal: AbortSignal) {
  const value = await send('GET', '/wda/activeAppInfo')
  signal.throwIfAborted()
  const { bundleId: app, pid } = (value ?? {}) as Record<string, unknown>
  if (!bundleId(app) || typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid < 1)
    throw Error('Invalid WDA active application')
  return { app, pid }
}

type Snapshot = Record<string, unknown> & { children?: Snapshot[] }

// parseIosLayout validates the whole tree and bounds its depth and size.
// Walk its preorder entries with the original nodes for attributes that are
// not part of the inspector model. The pinned WDA emits isVisible/isEnabled
// as "1" or "0", alongside the element's label, name and rectangle.
function matchesPage(source: unknown, app: string, marker: string) {
  const elements = parseIosLayout(source)
  const application = /^(?:XCUIElementType)?Application$/
  if (!application.test(elements[0].type)) return false
  let index = 0
  function visit(node: Snapshot, blocked: boolean): boolean {
    const element = elements[index++]
    const { rect, type, depth } = element
    const excluded = blocked || element.incomplete || element.availabilityUnknown ||
      element.visible === false || element.enabled === false || /SecureTextField$/i.test(type) ||
      (depth > 0 && application.test(type)) ||
      ['bundleId', 'bundleID', 'packageName'].some(key => node[key] !== undefined && node[key] !== app) ||
      ['isVisible', 'isEnabled'].some(key => node[key] !== undefined && node[key] !== '1' && node[key] !== true) ||
      ['secure', 'isSecure', 'isSecureTextEntry', 'password'].some(key =>
        node[key] !== undefined && node[key] !== '0' && node[key] !== false)
    // WDA's name may be an internal accessibility identifier.
    if (!excluded && depth > 0 && (element.visible || node.isVisible === '1' || node.isVisible === true) &&
        rect && rect.x + rect.width > 0 && rect.y + rect.height > 0 && element.label === marker)
      return true
    return node.children?.some(child => visit(child, excluded)) ?? false
  }
  return visit(source as Snapshot, false)
}

export async function runIosLinkSession(
  request: LinkRequest, signal: AbortSignal, send: IosLinkSend, beforeDispatch: () => void,
): Promise<LinkResult> {
  const { app, url, marker } = request
  signal.throwIfAborted()
  // Omitting bundleId would permit the Runner's default-app/Siri fallback.
  if (request.platform !== 'ios' || !bundleId(app) || !previewLink(url) ||
      typeof marker !== 'string' || !marker.trim() || marker.length > 256)
    return { receipt: 'unsent', state: 'unavailable' }
  try {
    const value = await send('POST', '/url', { url, bundleId: app }, beforeDispatch)
    signal.throwIfAborted()
    if (value !== null) return { receipt: 'unknown', state: 'unavailable' }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof WdaLinkRejected) return { receipt: 'rejected', state: 'rejected' }
    throw error
  }

  // During launch the old foreground app may still be reported. Wait for
  // stable identity, and never inspect another application's hierarchy.
  const deadline = performance.now() + 10000
  let other: { app: string; pid: number; since: number } | undefined
  let foreground: string | undefined
  while (performance.now() < deadline) {
    signal.throwIfAborted()
    const before = await activeApp(send, signal)
    const now = performance.now()
    if (now >= deadline) break
    foreground = before.app
    if (before.app !== app) {
      if (other?.app !== before.app || other.pid !== before.pid) other = { ...before, since: now }
      else if (now - other.since >= 1500)
        return { receipt: 'accepted', state: browsers.has(before.app) ? 'browser' : 'wrongApp', foreground }
    } else {
      other = undefined
      const source = await send('GET', '/source?format=json')
      signal.throwIfAborted()
      if (performance.now() >= deadline) break
      if (matchesPage(source, app, marker)) {
        const after = await activeApp(send, signal)
        foreground = after.app
        if (after.app === app && after.pid === before.pid && performance.now() < deadline)
          return { receipt: 'accepted', state: 'matched', foreground }
      }
    }
    await delay(250, undefined, { signal })
  }
  signal.throwIfAborted()
  return { receipt: 'accepted', state: 'timeout', foreground }
}
