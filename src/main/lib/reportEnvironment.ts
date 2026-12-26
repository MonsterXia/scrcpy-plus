// SPDX-License-Identifier: MIT
import type { Adb } from '@yume-chan/adb'
import type { ITarget } from 'common/types'
import type { ReportEnvironment } from 'common/problemReport'
import { readAndroidShellOutput } from './devices/androidShell'
import { foregroundProcesses } from './devices/androidInspection'
import { getIosOverview } from './devices/ios-usbmux'
import type { WdaClient } from './devices/ios-wda'
import { bindHdcRoute } from './hdc/base'
import { isHarmonyBundleName } from './hdc/bundleName'
import { readForegroundBundle } from './hdc/foregroundBundle'
import { parseBundleDump } from './hdc/bundle'

// Never substitute a transport address or personal device name for a model.
function field(value: unknown) {
  if (typeof value !== 'string') return
  const text = value.trim()
  return text && text.length <= 160 && !/[\\/@\p{Cc}]/u.test(text) ? text : undefined
}

export async function androidEnvironment(adb: Adb, signal: AbortSignal): Promise<ReportEnvironment> {
  const read = async (cmd: string) => (await readAndroidShellOutput(adb, cmd, 1024 * 1024, 5000, signal)).toString()
  const [release, model, app] = await Promise.all([
    read('getprop ro.build.version.release').then(field).catch(() => undefined),
    read('getprop ro.product.model').then(field).catch(() => undefined),
    foregroundProcesses(adb, signal).catch(() => undefined),
  ])
  const application = app?.name && /^[\w.]+$/.test(app.name) ? app.name : undefined
  const dump = application ? await read('dumpsys package ' + application).catch(() => '') : ''
  return { os: release && 'Android ' + release, model, application, version: field(dump.match(/^\s*versionName=([^\r\n]+)/m)?.[1]) }
}

export async function iosEnvironment(target: ITarget, client: WdaClient, signal: AbortSignal): Promise<ReportEnvironment> {
  const [overview, app] = await Promise.all([
    getIosOverview(target, signal).catch(() => undefined),
    client.request('GET', '/wda/activeAppInfo', undefined, signal).catch(() => undefined),
  ])
  return { os: field(overview?.osVersion), model: field(overview?.model),
    application: field(app?.value?.bundleId), version: field(app?.value?.version) }
}

export async function harmonyEnvironment(target: ITarget, signal: AbortSignal): Promise<ReportEnvironment> {
  const route = bindHdcRoute(target.key, target.connectionGeneration)
  const info: ReportEnvironment = { model: field(target.model), os: field(target.ohosVersion) }
  const app = await readForegroundBundle(route.shell).catch(() => undefined)
  if (!signal.aborted && app?.name && isHarmonyBundleName(app.name)) {
    const name = app.name
    info.application = name
    info.version = await route.shell('bm dump -n ' + name)
      .then(text => field(parseBundleDump(text, name).app.versionName)).catch(() => undefined)
  }
  route.assertCurrent()
  return info
}
