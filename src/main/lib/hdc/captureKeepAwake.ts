// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import type { bindHdcRoute } from './base'
import { captureTrace } from './captureTrace'
import { runFiniteShell } from './finiteShell'

// Both operations restart the inactivity timer on an awake display. Restore
// immediately on the phone: a later desktop cleanup cannot reach an unplugged
// device. Never send wakeup or synthetic input to a manually locked screen.
const refresh = `(
  command -v power-shell >/dev/null || exit 1
  trap 'exit 1' HUP INT TERM
  trap 'power-shell timeout -r' EXIT
  power-shell timeout -o 60000
)`
const refreshed = /^Override screen off time to 60000\r?\nRestore screen off time$/

export async function keepCaptureAwake(
  key: string,
  route: ReturnType<typeof bindHdcRoute>,
  capture: AbortSignal,
) {
  const active = AbortSignal.any([route.signal, capture])
  const { host, port } = route.endpoint
  try {
    while (!active.aborted) {
      const output = await runFiniteShell(key, refresh, {
        host, port, timeoutMs: 3000,
        // Closing a window can cancel a pending request, but must not cut
        // the shell off between the override and its matching restore.
        signal: route.signal, onDispatch: () => {
          active.throwIfAborted()
          route.assertCurrent()
        },
      })
      if (!refreshed.test(output.trim())) throw new Error('Power command unconfirmed')
      captureTrace('keep-awake.refreshed')
      await delay(6000, undefined, { signal: active, ref: false })
    }
  } catch {
    // Older firmware can lack power-shell. Do not replay an unknown write
    // or interrupt video and input just because power management failed.
    if (!active.aborted) console.warn('Harmony screen timeout refresh unavailable')
  } finally {
    captureTrace('keep-awake.stopped')
  }
}
