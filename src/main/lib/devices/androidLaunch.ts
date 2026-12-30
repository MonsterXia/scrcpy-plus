// SPDX-License-Identifier: MIT
import { DOMParser } from '@xmldom/xmldom'
import type { Adb } from '@yume-chan/adb'
import { setTimeout as delay } from 'node:timers/promises'
import type { LaunchRequest, LaunchResult } from 'common/androidLaunch'
import { withAndroidAdb } from './android'
import { androidStartBundle, currentUser, isActivity, packageArgument, shell, uniquePackageUid } from './androidApps'
import { androidDumpLayout, AndroidHierarchyFileMissing, resumedActivity } from './androidInspection'

async function priorState(adb: Adb, user: string, name: string, signal: AbortSignal): Promise<LaunchResult['before']> {
  const uid = await uniquePackageUid(adb, user, name, signal)
  if (!uid) return 'unknown'
  const [header, ...rows] = (await shell(adb, 'ps -A -o PID,UID', 5000, signal)).split(/\r?\n/)
  if (!/^PID\s+UID\s*$/.test(header) || !rows.length) return 'unknown'
  let found = false
  for (const line of rows) {
    const row = /^\s*([1-9]\d*)\s+(\d+)\s*$/.exec(line)
    if (!row) return 'unknown'
    if (row[2] === uid) found = true
  }
  if (found) return 'running'
  // A filtered or incomplete ps can omit live processes. Require ActivityManager
  // to independently report absence for the same user and application UID.
  const state = await shell(adb, `cmd activity get-uid-state ${uid}`, 5000, signal)
  return /^\d+ \(NONEXISTENT\)$/.test(state) ? 'stopped' : 'unknown'
}

export function hasTarget(xml: string, { name, field, value }: Pick<LaunchRequest, 'name' | 'field' | 'value'>) {
  const invalid = (): never => { throw Error('Invalid page hierarchy') }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) invalid()
  const doc = new DOMParser({ onError: invalid }).parseFromString(xml, 'application/xml')
  const nodes = Array.from(doc.getElementsByTagName('node'))
  if (doc.documentElement?.tagName !== 'hierarchy' || !nodes.length || nodes.length > 20000) invalid()
  const excluded = new Set<object>()
  for (const node of nodes) {
    const get = (key: string) => node.getAttribute(key)
    if ((node.parentNode && excluded.has(node.parentNode)) || get('enabled') !== 'true' ||
        ['visible', 'visible-to-user'].some(key => node.hasAttribute(key) && get(key) !== 'true') ||
        get('password') === 'true') {
      excluded.add(node)
      continue
    }
    if (get('package') !== name || get(field) !== value) continue
    const bounds = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(get('bounds') ?? '')
    if (bounds && Number(bounds[3]) > Math.max(0, Number(bounds[1])) &&
        Number(bounds[4]) > Math.max(0, Number(bounds[2]))) return true
  }
  return false
}

export async function measureLaunch(key: string, request: LaunchRequest, cancel: AbortSignal): Promise<LaunchResult> {
  const { name, activity, scope, field, value } = request
  packageArgument(name)
  if (!isActivity(name, activity) || !['text', 'resource-id'].includes(field) ||
      typeof value !== 'string' || !value.trim() || value.length > 256) throw Error('Invalid launch target')

  const target = { key, connectionGeneration: scope.connectionGeneration }
  const setup = AbortSignal.any([cancel, AbortSignal.timeout(20000)])
  return withAndroidAdb<LaunchResult>(target, async (adb, lease) => {
    const user = await currentUser(adb, setup, scope.androidUserId)
    const release = await shell(adb, 'getprop ro.build.version.release', 3000, setup).catch(() => '')
    const before = await priorState(adb, user, name, setup).catch(() => 'unknown' as const)
    const context = { before, release: release.slice(0, 64) }
    let start = 0
    const timer = new AbortController()
    const signal = AbortSignal.any([cancel, timer.signal])
    let expiry: ReturnType<typeof setTimeout> | undefined
    let launched = false, checked = false
    try {
      await androidStartBundle(target, name, activity, () => {
        setup.throwIfAborted()
        lease.assertCurrent()
        start = performance.now()
        expiry = setTimeout(() => timer.abort(), 15000)
      }, user, signal)
      launched = true
      while (performance.now() - start < 15000) {
        signal.throwIfAborted()
        lease.assertCurrent()
        await currentUser(adb, signal, user)
        const foreground = await resumedActivity(adb, signal)
        // Retry the whole observation, including identity checks, on a transient missing dump.
        const xml = foreground && await androidDumpLayout(target, 4 * 1024 * 1024, signal).catch((error: unknown) => {
          if (error instanceof AndroidHierarchyFileMissing) return undefined
          throw error
        })
        if (!foreground || !xml) {
          await delay(250, undefined, { signal })
          continue
        }
        const match = hasTarget(xml, request)
        const after = await resumedActivity(adb, signal)
        await currentUser(adb, signal, user)
        lease.assertCurrent()
        signal.throwIfAborted()
        const elapsed = performance.now() - start
        if (elapsed >= 15000) break
        if (after) {
          checked = true
          if (match && foreground.name === name && foreground.user === user &&
              after.name === name && after.user === user && after.token === foreground.token)
            return { ...context, state: 'ready', elapsedMs: Math.round(elapsed) }
        }
        await delay(250, undefined, { signal })
      }
    } catch {
      cancel.throwIfAborted()
      if (!launched) return { ...context, state: 'failed' }
      if (!timer.signal.aborted) return { ...context, state: 'unavailable' }
    } finally {
      clearTimeout(expiry)
    }
    return { ...context, state: checked ? 'timeout' : 'unavailable' }
  }, setup)
}
