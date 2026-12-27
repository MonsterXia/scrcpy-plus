// SPDX-License-Identifier: MIT
import { sendAll } from 'share/main/lib/window'
import { AndroidUserChanged, withAndroidAdb } from '../devices/android'
import { verifyInstalledApk } from '../devices/androidApps'
import type { ITarget } from '../../../common/types'
import type { DeploymentAdapter } from './deployment'
import { readApkMetadata } from './apk'

function pinned({ key, androidAttachment }: ITarget) {
  if (!androidAttachment || !Number.isSafeInteger(androidAttachment) || androidAttachment < 1)
    throw Error('Missing attachment')
  return { key, androidAttachment }
}

export const androidDeployment: DeploymentAdapter = {
  extension: '.apk',
  read: readApkMetadata,
  async inspect(target) {
    const signal = AbortSignal.timeout(30000)
    return withAndroidAdb(pinned(target), async (_, lease) => {
      const user = await lease.installUser(signal)
      lease.assertCurrent()
      return { user }
    }, signal)
  },
  async install({ target, source, metadata, user, check, cancelled }) {
    if (!user) return 'user-changed'
    const signal = AbortSignal.timeout(150000)
    let dispatched = false
    try {
      return await withAndroidAdb(pinned(target), async (adb, lease) => {
        const guard = () => {
          lease.assertCurrent()
          check()
        }
        guard()
        await lease.installApk(source, () => {
          guard()
          dispatched = true
        }, signal, user, guard)
        sendAll('applicationListChanged', target.key)
        lease.assertCurrent()
        const verified = await verifyInstalledApk(adb, user, metadata, signal)
        lease.assertCurrent()
        return verified ? 'success' as const : 'unknown' as const
      }, signal, () => console.warn('Android deployment transport cleanup unconfirmed'))
    } catch (error) {
      if (dispatched) {
        return error instanceof Error && /^Failure \[INSTALL_[A-Z_]+\b/m.test(error.message)
          ? 'rejected' : 'unknown'
      }
      if (error instanceof AndroidUserChanged) return 'user-changed'
      if (cancelled()) return 'cancelled'
      return 'disconnected'
    }
  },
}
