// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { type LinkRequest, type LinkResult, validLinkRequest } from 'common/appLinks'
import { AndroidConnectionChanged, withAndroidAdb } from './android'
import { currentUser, packageArgument, shell } from './androidApps'
import { androidDumpLayout, AndroidHierarchyFileMissing, resumedActivity } from './androidInspection'
import { hasTarget } from './androidLaunch'
import { readAndroidShell } from './androidShell'

// am echoes the URI even on failure. Keep both the output and transport
// exceptions inside this boundary and return only the normalized outcome.
function classify(output: string): LinkResult | undefined {
  const code = /\nSCRCPY_EXIT:(\d+)\r?\n?$/.exec(output)
  if (!code) return { receipt: 'unknown', state: 'unavailable' }
  if (/^Error: Activity not started, unable to resolve\b|^Error: Activity class .* does not exist\./mi.test(output))
    return { receipt: 'unmatched', state: 'unmatched' }
  if (code[1] !== '0' || /^(?:Error|Exception|SecurityException|java\.lang\.SecurityException|Permission Denial)\b/mi.test(output))
    return { receipt: 'rejected', state: 'rejected' }
  if (/^Status: timeout$/m.test(output)) return { receipt: 'unknown', state: 'timeout' }
  if (!/^Starting: Intent\b/m.test(output) || !/^Status: ok$/m.test(output) ||
      !/^Complete$/m.test(output) || /^Warning:(?! Activity not started, intent has been delivered\b)/m.test(output))
    return { receipt: 'unknown', state: 'unavailable' }
}

function chooser(name: string, component: string) {
  return ['android', 'com.android.intentresolver', 'com.google.android.intentresolver'].includes(name) &&
    /(?:^|\.)(?:ResolverActivity|ChooserActivity)$/.test(component)
}

export async function openAndroidLink(request: LinkRequest, cancel: AbortSignal): Promise<LinkResult> {
  const { key, connectionGeneration, androidUserId: user, app, url, marker } = request
  const target = { key, connectionGeneration }
  const timeout = AbortSignal.timeout(15000)
  const signal = AbortSignal.any([cancel, timeout])
  const expires = performance.now() + 15000
  let receipt: LinkResult['receipt'] = 'unsent'
  let foreground: string | undefined
  try {
    if (request.platform !== 'android' || !validLinkRequest(request)) return { receipt, state: 'unavailable' }
    packageArgument(app)
    return await withAndroidAdb<LinkResult>(target, async (adb, lease) => {
      function verify(active: string) {
        if (active !== user || lease.generation !== connectionGeneration)
          throw new AndroidConnectionChanged()
        lease.assertCurrent()
        signal.throwIfAborted()
      }
      verify(await currentUser(adb, signal))
      const list = await shell(adb, `pm list packages --user ${user} ${app}`, 5000, signal)
      if (!list.split(/\r?\n/).includes('package:' + app)) return { receipt, state: 'unmatched' }

      const quoted = "'" + url.replaceAll("'", "'\"'\"'") + "'"
      const command = `am start -W --user ${user} -a android.intent.action.VIEW` +
        ` -c android.intent.category.BROWSABLE -p ${app} -d ${quoted}; printf '\\nSCRCPY_EXIT:%d\\n' "$?"`
      verify(await currentUser(adb, signal))
      if (performance.now() >= expires) return { receipt, state: 'timeout' }
      receipt = 'unknown'
      const failure = classify(await readAndroidShell(adb, command, 64 * 1024, 15000, signal))
      if (failure) return failure
      receipt = 'accepted'

      // Only reads may repeat. Bind a matching node to the same resumed
      // activity on both sides of the UI Automator snapshot.
      while (performance.now() < expires) {
        verify(await currentUser(adb, signal))
        const before = await resumedActivity(adb, signal)
        if (before && before.user === user) {
          foreground = before.name
          const isChooser = chooser(before.name, before.component)
          if (isChooser || before.name !== app) {
            verify(await currentUser(adb, signal))
            return { receipt, state: isChooser ? 'chooser' : 'wrongApp', foreground }
          }
          const xml = await androidDumpLayout(target, 4 * 1024 * 1024, signal).catch((error: unknown) => {
            if (error instanceof AndroidHierarchyFileMissing) return undefined
            throw error
          })
          if (xml && hasTarget(xml, { name: app, field: 'text', value: marker })) {
            const after = await resumedActivity(adb, signal)
            verify(await currentUser(adb, signal))
            if (after?.user === user && after.name === app && after.token === before.token &&
                after.component === before.component && performance.now() < expires)
              return { receipt, state: 'matched', foreground }
          }
        }
        await delay(250, undefined, { signal })
      }
      return { receipt, state: 'timeout', foreground }
    }, signal)
  } catch (error) {
    if (cancel.aborted) return { receipt, state: 'cancelled', foreground }
    if (error instanceof AndroidConnectionChanged) return { receipt, state: 'disconnected' }
    if (timeout.aborted || (error instanceof Error && error.name === 'TimeoutError'))
      return { receipt, state: 'timeout', foreground }
    return { receipt, state: 'unavailable', foreground }
  }
}
