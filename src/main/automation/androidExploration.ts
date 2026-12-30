// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { ITarget } from '../../common/types'
import { links, type AndroidShop, type Page } from '../../common/automation/exploration'
import { acquireAndroidAdb } from '../lib/devices/android'
import { currentUser, packageArgument, requireDebugApp, shell } from '../lib/devices/androidApps'
import { resumedActivity } from '../lib/devices/androidInspection'

type Current = (key: string) => ITarget | undefined

// Registered receivers only. Never start an activity, inject coordinates or
// use text from the app as a command. The test app compares its own page
// revision in the UI thread before following the link.
export async function openAndroidShop(target: AndroidShop, current: Current, lifetime: AbortSignal) {
  const { key, androidAttachment } = target
  const name = packageArgument(target.packageName)
  const matches = () => {
    const row = current(key)
    return (
      !!row &&
      row.key === key &&
      row.platform === 'android' &&
      row.transport === 'usb' &&
      row.state === 'ready' &&
      !row.ambiguousIdentity &&
      row.androidAttachment === androidAttachment
    )
  }
  if (!matches()) throw Error('Device unavailable')
  const initial = AbortSignal.any([lifetime, AbortSignal.timeout(12000)])
  const lease = await acquireAndroidAdb({ key, androidAttachment }, initial)
  const { adb } = lease
  const live = () => matches() && lease.current()
  function check(signal: AbortSignal) {
    signal.throwIfAborted()
    if (!live()) throw Error('Device changed')
  }
  try {
    check(initial)
    const user = await currentUser(adb, initial)
    const original = await resumedActivity(adb, initial)
    if (original?.name !== name || original.user !== user) throw Error('App unavailable')
    async function foreground(signal: AbortSignal) {
      check(signal)
      await currentUser(adb, signal, user)
      const top = await resumedActivity(adb, signal)
      check(signal)
      if (top?.name !== name || top.user !== user || top.token !== original?.token)
        throw Error('Activity changed')
    }
    async function request(
      action: Page | 'read',
      expected: string,
      page: Page,
      signal: AbortSignal,
      dispatch?: () => void,
    ) {
      await foreground(signal)
      check(signal)
      const id = randomUUID()
      dispatch?.()
      const output = await shell(
        adb,
        `am broadcast --user ${user} --receiver-registered-only -a io.scrcpyplus.EXPLORE_V1 -p ${name} --es request ${id} --es target ${action} --es expected ${expected}`,
        5000,
        signal,
      )
      const receipts = output.split(/\r?\n/).filter((line) => line.startsWith('Broadcast completed:'))
      const match = receipts[0]?.match(
        /^Broadcast completed: result=-1, data="sp1:([a-f0-9-]{36}):(home|catalog|detail):([a-f0-9-]{36})"$/,
      )
      if (
        receipts.length !== 1 ||
        !match ||
        match[1] !== id ||
        match[2] !== page ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(match[3])
      )
        throw Error('No matching application receipt')
      await foreground(signal)
      return match[3]
    }
    await requireDebugApp(adb, name, user, initial)
    let revision = await request('read', 'none', 'home', initial)
    let page: Page = 'home'
    return {
      live,
      release: lease.release,
      async visit(from: Page, to: Page, dispatch: () => void) {
        const signal = AbortSignal.any([lifetime, AbortSignal.timeout(12000)])
        await lease.verifyAttachment?.()
        check(signal)
        await requireDebugApp(adb, name, user, signal)
        if (
          from !== page ||
          !links[from].includes(to) ||
          (await request('read', 'none', from, signal)) !== revision
        )
          throw Error('Page changed')
        const next = await request(to, revision, to, signal, dispatch)
        if (next === revision || (await request('read', 'none', to, signal)) !== next)
          throw Error('Unverified destination')
        revision = next
        page = to
      },
    }
  } catch (error) {
    await lease.release()
    throw error
  }
}
