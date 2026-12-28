// SPDX-License-Identifier: MIT
import type { Adb } from '@yume-chan/adb'
import type { AndroidProcessSample, AndroidProcessTarget, FrameSnapshot } from 'common/androidPerformance'
import { uniquePackageUid } from './androidApps'
import { readProcessSample } from './androidPerformance'
import { parseFrameStats } from './androidFrameStats'
import { readAndroidShell } from './androidShell'

type Reading = Extract<AndroidProcessSample, { state: 'ok' }>

export async function withFrameStats(adb: Adb, target: AndroidProcessTarget, sample: Reading,
  cancel: AbortSignal): Promise<AndroidProcessSample> {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(2500)])
  const { bundle, name, user, uid, pid } = target
  const missing = (state: Exclude<FrameSnapshot['state'], 'ok'>): Reading => ({ ...sample, frames: { state } })
  if (typeof bundle !== 'string' || !bundle || name.split(':')[0] !== bundle ||
      !Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff) return missing('unlinked')

  try {
    if (await uniquePackageUid(adb, user, bundle, signal) !== uid) return missing('unlinked')
    // ActivityManager accepts a numeric PID. Never interpolate names or reset counters.
    const output = await readAndroidShell(adb,
      `dumpsys gfxinfo ${pid} framestats && printf '\\nSCRCPY_GFX_END\\n'`, 2 * 1024 * 1024, 2500, signal)
    const after = await readProcessSample(adb, target, signal)
    if (after.state === 'gone' || after.state === 'changed') return after
    if (after.state !== 'ok') return missing('unavailable')
    if (after.start !== sample.start) return { state: 'changed' }
    if (/permission (?:denied|denial)|securityexception/i.test(output)) return missing('denied')
    const complete = /\r?\nSCRCPY_GFX_END\r?\n?$/.exec(output)
    if (!complete) return missing('unavailable')
    return { ...sample, frames: parseFrameStats(output.slice(0, complete.index), target) }
  } catch {
    cancel.throwIfAborted()
    return missing('unavailable')
  }
}
