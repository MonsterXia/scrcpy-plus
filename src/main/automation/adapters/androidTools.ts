import { isWorkflowEmulator } from '../../../common/automation/workflowEmulator'
import type { ITarget } from '../../../common/types'
import { listShellDirectory } from './directoryListing'
import { automationAppInfo } from './applicationInfo'
import { withAndroidAdb, getAndroidOverview, installAndroidApk } from '../../lib/devices/android'
import { androidAttachmentTarget } from '../../lib/devices/androidTarget'
import { androidTargetError } from './android'
import {
  androidGetBundles, androidGetBundleCatalog, androidGetBundleInfos, androidGetProcesses, androidStartBundle, androidStopBundle,
  androidUninstallBundle, androidCleanBundleData, androidCleanBundleCache, AndroidCacheUnsupportedError, packageArgument, isActivity,
} from '../../lib/devices/androidApps'
import { androidDumpLayout, androidGetTopBundle, captureAndroidPng } from '../../lib/devices/androidInspection'
import { androidWebTools } from './webTools'
import { readAndroidShellOutput } from '../../lib/devices/androidShell'
import { AutomationFault, checkContext, MAX_IMAGE_BYTES, MAX_REQUEST_BYTES } from '../../../common/automation/protocol'
import type { AutomationContext } from '../../../common/automation/protocol'
import type { TargetOperation, TargetTools } from './harmonyTools'
import { runOneShotShell } from './oneShotShell'
import { waitForRead } from './waitForRead'
import { withInstallationSource } from './installSource'
import { workspaceArtifact } from './workspaceArtifacts'
import { captureLogcat } from './logcat'

function catalogTarget(target: ITarget) {
  return isWorkflowEmulator(target) ? androidAttachmentTarget(target) : target.key
}

function packageName(value: unknown) {
  try { return packageArgument(value as string) }
  catch { throw new AutomationFault('INVALID_ARGUMENT', 'Invalid Android package name') }
}

// Check again at the device write, after opening ADB, resolving the active user,
// or waiting in the APK install queue. Never replay a disconnected write.
async function write<T>(context: AutomationContext, operation: (dispatch: () => void) => Promise<T>) {
  let sent = false
  const dispatch = () => { checkContext(context); context.checkWorkflowTarget?.(); sent = true }
  try {
    return await waitForRead(context, () => operation(dispatch))
  } catch (error) {
    if (!sent) {
      if (error instanceof AndroidCacheUnsupportedError) throw new AutomationFault('UNSUPPORTED', error.message)
      throw androidTargetError(error)
    }
    const code = error instanceof AutomationFault ? error.code : 'OUTCOME_UNKNOWN'
    throw new AutomationFault(code, 'Android operation completion is unconfirmed', 'unknown')
  }
}

// This is a precondition on the active user, never a request to switch users.
function expectedUser(params: Record<string, unknown>) {
  return params.androidUserId === undefined ? undefined : String(params.androidUserId)
}

function appAction(action: typeof androidStopBundle): TargetOperation {
  return async (params, context, target) => {
    const name = packageName(params.bundle)
    await write(context, dispatch => action(target.key, name, dispatch, expectedUser(params)))
    return { completed: true }
  }
}

export const androidTools: TargetTools = {
  'overview.get': (_p, c, target) => waitForRead(c, () => getAndroidOverview(target)),
  'apps.list': (p, c, target) => waitForRead(c, async () => {
    if (typeof p.matchLabel !== 'string' && !p.withAndroidUser) {
      return androidGetBundles(catalogTarget(target), p.userOnly !== true, expectedUser(p))
    }
    const { names, scope } = await androidGetBundleCatalog(catalogTarget(target), p.userOnly !== true, expectedUser(p))
    checkContext(c)
    const result = (bundles: string[]) => p.withAndroidUser
      ? { bundles, androidUserId: Number(scope.androidUserId) } : bundles
    if (typeof p.matchLabel !== 'string') return result(names)
    const label = p.matchLabel.trim().toLowerCase()
    const matches: string[] = []
    // Drop icons after each batch. Pin metadata reads to the enumerated user.
    for (let index = 0; index < names.length; index += 64) {
      checkContext(c)
      const apps = await androidGetBundleInfos(catalogTarget(target), names.slice(index, index + 64), c.signal, scope.androidUserId)
      for (const app of apps) if (app.label.trim().toLowerCase() === label) matches.push(app.bundleName)
    }
    return result(matches)
  }),
  'apps.info': async (p, c, target) => {
    const reader = new AbortController()
    const signal = AbortSignal.any([c.signal, reader.signal])
    const [info] = await waitForRead(c, () => androidGetBundleInfos(catalogTarget(target), [packageName(p.bundle)], signal, expectedUser(p)))
      .finally(() => reader.abort())
    if (!info) throw new AutomationFault('UNAVAILABLE', 'Application metadata is unavailable')
    return automationAppInfo(info)
  },
  'apps.top': (_p, c, target) => waitForRead(c, () => androidGetTopBundle(androidAttachmentTarget(target), c.signal)),
  'files.list': (p,c,target) => listShellDirectory(p, command =>
    withAndroidAdb(target.key, async adb =>
      (await readAndroidShellOutput(adb, command, MAX_REQUEST_BYTES, c.deadline - Date.now(), c.signal)).toString('utf8'), c.signal)),
  'processes.list': (_p, c, target) => waitForRead(c, () => androidGetProcesses(target.key)),
  'apps.start': async (p, c, target) => {
    const name = packageName(p.bundle)
    const activity = p.ability as string
    if (!isActivity(name, activity)) throw new AutomationFault('INVALID_ARGUMENT', 'Use the package/activity component from apps.info')
    await write(c, dispatch => androidStartBundle(androidAttachmentTarget(target), name, activity, dispatch, expectedUser(p)))
    return { completed: true }
  },
  'apps.stop': appAction(androidStopBundle),
  'apps.uninstall': appAction(androidUninstallBundle),
  'apps.clear-data': appAction(androidCleanBundleData),
  'apps.clear-cache': appAction(androidCleanBundleCache),
  'apps.install': async (p, c, target) => {
    const deadline = AbortSignal.timeout(Math.max(1, c.deadline - Date.now()))
    const signal = AbortSignal.any([c.signal, deadline])
    const result = await write(c, dispatch => withInstallationSource(p.path as string, { ...c, signal },
      file => installAndroidApk(target.key, file, dispatch, signal, expectedUser(p)), '.apk'))
    return { completed: true, cleanupConfirmed: result.cleanupConfirmed }
  },
  'shell.run': (p, c, target) => write(c, dispatch =>
    runOneShotShell(p.command as string, Number(p.maxBytes ?? 131072), c, command =>
      withAndroidAdb(target.key, async adb => {
        dispatch()
        const bytes = await readAndroidShellOutput(adb, command, 16 * 1024 * 1024, c.deadline - Date.now(), c.signal)
        return bytes.toString('utf8')
      }))),
  'logs.capture': (p, c, target) => waitForRead(c, () => withAndroidAdb(target.key, adb =>
    captureLogcat(adb, Number(p.durationMs ?? 5000), Number(p.maxBytes ?? 1048576), c))),
  'layout.dump': async (p, c, target) => waitForRead(c, async () => {
    const selected = androidAttachmentTarget(target)
    const xml = Buffer.from(await androidDumpLayout(selected, MAX_REQUEST_BYTES, c.signal))
    if (!p.withDisplay) return workspaceArtifact('application/xml', xml)
    checkContext(c)
    const output = await withAndroidAdb(selected, adb =>
      readAndroidShellOutput(adb, 'wm size', 4096, c.deadline - Date.now(), c.signal), c.signal)
    // UI Automator can omit status/navigation bars. Use the active override if present.
    const size = [...output.toString().matchAll(/(?:Physical|Override) size:\s*(\d+)x(\d+)/g)].at(-1)
    if (!size) throw new AutomationFault('UNAVAILABLE', 'Android display size is unavailable')
    return workspaceArtifact('application/xml', xml, { width: Number(size[1]), height: Number(size[2]) })
  }),
  'screen.snapshot': async (_p, c, target) => workspaceArtifact('image/png',
    await waitForRead(c, () => captureAndroidPng(target.key, MAX_IMAGE_BYTES, c.signal))),
  ...androidWebTools,
}
