import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { AppCatalogQuery, HarmonyAppScope, IBundleInfo, InstallResult } from 'common/types'
import type { DeviceClient } from './serverPort'
import { handleEvent } from 'share/main/lib/util'
import { bindHdcRoute, HdcConnectionChanged, shell } from './base'
import { getBundles } from './bundleList'
import { isHarmonyBundleName } from './bundleName'
import { readForegroundBundle } from './foregroundBundle'
import { getOnlineBundleInfo } from './onlineBundleInfo'
import log from 'share/common/log'
import { sendAll } from 'share/main/lib/window'

const logger = log('hdcBundle')

let client: DeviceClient
type AppRoute = ReturnType<typeof bindHdcRoute>

export { getBundles }

interface BundleDump {
  name?: unknown
  installTime?: unknown
  releaseType?: unknown
  mainEntry?: unknown
  hapModuleNames?: unknown[]
  hapModuleInfos?: { mainAbility?: unknown; abilityInfos?: { name?: unknown }[] }[]
  applicationInfo?: {
    bundleName?: unknown
    label?: unknown
    isSystemApp?: unknown
    versionName?: unknown
    versionCode?: unknown
    apiTargetVersion?: unknown
    vendor?: unknown
  }
}

export function parseBundleDump(output: string, bundleName: string) {
  const text = output.trim()
  const headerEnd = text.indexOf('\n')
  const hasHeader = headerEnd >= 0 && text.slice(0, headerEnd).trim() === bundleName + ':'
  if (text[0] !== '{' && !hasHeader) {
    throw new Error('Unexpected bm dump header or command error: ' + text.slice(0, 160))
  }

  const dump: BundleDump | null = JSON.parse(text[0] === '{' ? text : text.slice(headerEnd + 1))
  const app = dump?.applicationInfo
  if (!dump || !app || typeof app !== 'object' || Array.isArray(app)) {
    throw new Error('Missing or invalid applicationInfo')
  }
  const reportedNames = [dump.name, app.bundleName]
  if (reportedNames.some(name => name !== undefined && name !== bundleName)) {
    throw new Error('bm dump bundle name does not match the requested bundle')
  }

  return { dump, app }
}

function findLaunchAbility(dump: BundleDump): string | undefined {
  const { hapModuleNames, hapModuleInfos, mainEntry } = dump
  if (!Array.isArray(hapModuleNames) || !Array.isArray(hapModuleInfos)) return
  const index = hapModuleNames.indexOf(mainEntry)
  if (index < 0) return
  const entry = hapModuleInfos[index]
  const ability = entry?.mainAbility || entry?.abilityInfos?.[0]?.name
  return typeof ability === 'string' && ability ? ability : undefined
}

function deviceLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (text[0] === '$' || /^(error|usage)\s*:/i.test(text)) return
  for (const char of text) {
    if (char.charCodeAt(0) < 32) return
  }
  return text || undefined
}

function validateDesktopBundleName(value: unknown, context?: DeviceOperationContext) {
  if (!context && !isHarmonyBundleName(value)) {
    throw new Error('Invalid application bundle name')
  }
}

export async function getBundleInfos(
  connectKey: string,
  bundleNames: string[],
  context?: DeviceOperationContext,
  route?: AppRoute,
): Promise<IBundleInfo[]> {
  const read = route?.shell ?? ((command: string) => shell(connectKey, command, context))
  let labelSupport: Promise<boolean> | undefined

  async function resolveLabel(bundleName: string, command: string) {
    // Share the probe within this request. Later refreshes query the device again.
    labelSupport ??= read('bm dump -h').then(
      help => /^\s*-l,\s*--label\b/m.test(help),
      error => {
        logger.warn('Failed to check bundle label support', connectKey, error)
        return false
      }
    )
    if (!await labelSupport) return

    try {
      const label = deviceLabel(await read(command + ' -l'))
      if (label !== undefined) return label
      throw new Error('Empty, unresolved or invalid bundle label response')
    } catch (error) {
      logger.warn('Failed to read bundle label', connectKey, bundleName, error)
    }
  }

  const infos: IBundleInfo[] = []
  for (const name of bundleNames) {
    try {
      validateDesktopBundleName(name, context)
      const command = 'bm dump -n ' + name
      const { dump, app } = parseBundleDump(await read(command), name)
      const launchEntry = dump.mainEntry ? findLaunchAbility(dump) : undefined
      if (dump.mainEntry && launchEntry === undefined) {
        logger.warn('Missing main ability for bundle', connectKey, name)
      }

      const localLabel = deviceLabel(app.label) ?? await resolveLabel(name, command)
      const system = app.isSystemApp === true
      const store = !context && !system && !name.startsWith('com.huawei')
        ? await getOnlineBundleInfo(name).catch((error: Error) => {
          logger.warn('Online bundle info unavailable; using device metadata', name, error.message)
          return undefined
        })
        : undefined

      infos.push({
        bundleName: name,
        label: localLabel ?? (store?.name || name),
        icon: store?.icon || '',
        system,
        versionName: typeof app.versionName === 'string' ? app.versionName : '',
        apiTargetVersion: typeof app.apiTargetVersion === 'number' ? app.apiTargetVersion : 0,
        vendor: typeof app.vendor === 'string' ? app.vendor : '',
        installTime: typeof dump.installTime === 'number' ? dump.installTime : 0,
        releaseType: typeof dump.releaseType === 'string' ? dump.releaseType : '',
        ...(launchEntry === undefined ? {} : { launchEntry }),
      })
    } catch (error) {
      logger.warn('Failed to read bundle info', connectKey, name, error)
    }
  }
  route?.assertCurrent()
  return infos
}

async function runBundleCommand(
  connectKey: string,
  words: string[],
  context?: DeviceOperationContext,
  route?: AppRoute,
) {
  const command = words.join(' ') + `; printf '\\nSCRCPY_APP_EXIT:%s\\n' "$?"`
  const output = await (route ? route.shell(command) : shell(connectKey, command, context))
  const failed = /^\s*(?:\[Fail\]|\[E\d{6}\]|error:|failed)/im.test(output)
  const success = (context ? /\nSCRCPY_APP_EXIT:0\r?\n?$/ : /(?:^|\n)SCRCPY_APP_EXIT:0\r?\n?$/).test(output)
  if (context && (failed || !success)) {
    throw new Error('Application operation success was not confirmed')
  }
  if (failed) throw new Error('Application operation failed')
  if (!success) throw new Error('Application operation success was not confirmed')
}

function quoteLaunchArgument(value: string) {
  return "'" + value.split("'").join("'\"'\"'") + "'"
}

export async function startBundle(
  connectKey: string,
  bundleName: string,
  ability: string,
  context?: DeviceOperationContext,
  route?: AppRoute,
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(
    connectKey,
    ['aa', 'start', '-a', quoteLaunchArgument(ability), '-b', quoteLaunchArgument(bundleName)],
    context,
    route,
  )
}

export async function startHarmonyFavorite(key: string, name: string, generation: number, beforeWrite: () => void) {
  validateDesktopBundleName(name)
  const route = bindHdcRoute(key, generation, beforeWrite)
  const { dump } = parseBundleDump(await route.shell('bm dump -n ' + name), name)
  const ability = dump.mainEntry ? findLaunchAbility(dump) : undefined
  if (!ability) throw new Error('Missing HarmonyOS launch ability')
  await startBundle(key, name, ability, undefined, route)
}

export async function stopBundle(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext,
  route?: AppRoute,
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['aa', 'force-stop', bundleName], context, route)
}

export async function cleanBundleData(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext,
  route?: AppRoute,
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['bm', 'clean', '-n', bundleName, '-d'], context, route)
}

export async function cleanBundleCache(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext,
  route?: AppRoute,
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['bm', 'clean', '-n', bundleName, '-c'], context, route)
}

async function changeAutomationPackage(
  connectKey: string,
  operation: 'install' | 'uninstall',
  operand: string,
  context: DeviceOperationContext,
) {
  if (context.deviceKey !== connectKey || !context.host) {
    throw new Error('Device context mismatch')
  }
  const args = operation === 'install' ? ['install', '-r', operand] : ['uninstall', operand]
  const output = await context.host(args)
  if (!output.includes(operation + ' bundle successfully')) {
    const action = operation === 'install' ? 'Installation' : 'Uninstall'
    throw new Error(action + ' success was not confirmed')
  }
  notifyApplicationListChanged(connectKey)
}

// Refresh the application and process lists only after confirmed changes.
function notifyApplicationListChanged(connectKey: string) {
  try {
    sendAll('applicationListChanged', connectKey)
  } catch (error) {
    logger.warn('Failed to notify windows after the application list changed', error)
  }
}

export function installBundle(connectKey: string, hap: string, context: DeviceOperationContext) {
  return changeAutomationPackage(connectKey, 'install', hap, context)
}

export function uninstallBundle(connectKey: string, bundleName: string, context: DeviceOperationContext) {
  return changeAutomationPackage(connectKey, 'uninstall', bundleName, context)
}

function appRoute(key: string, scope: HarmonyAppScope) {
  if (scope?.platform !== 'harmony' || scope.androidUserId !== undefined ||
      !Number.isSafeInteger(scope.connectionGeneration) || scope.connectionGeneration < 1)
    throw new Error('HarmonyOS app device scope is unavailable')
  return bindHdcRoute(key, scope.connectionGeneration)
}

export async function installDesktopPackage(
  key: string, file: string, scope: HarmonyAppScope, beforeDispatch?: () => void,
): Promise<InstallResult> {
  let route: AppRoute
  let dispatched = false
  try {
    route = appRoute(key, scope)
    const target = await client.getTarget(key)
    route.assertCurrent()
    await target.install(file, () => {
      // Mixed-case HAPs may have been copied asynchronously since the last check.
      route.assertCurrent()
      beforeDispatch?.()
      dispatched = true
    })
  } catch (error) {
    // After dispatch the device may have installed the package despite disconnecting.
    if (!dispatched && error instanceof HdcConnectionChanged) return 'connection-changed'
    throw error
  }
  route.assertCurrent()
  notifyApplicationListChanged(key)
}

// Application.tsx refreshes its own catalog after a desktop uninstall.
async function uninstallDesktopPackage(key: string, bundleName: string, scope: HarmonyAppScope) {
  const route = appRoute(key, scope)
  validateDesktopBundleName(bundleName)
  const target = await client.getTarget(key)
  route.assertCurrent()
  await target.uninstall(bundleName, route.assertCurrent)
  route.assertCurrent()
}

export const getTopBundle = async (connectKey: string, context?: DeviceOperationContext) => {
  return readForegroundBundle(context
    ? command => shell(connectKey, command, context)
    : bindHdcRoute(connectKey).shell)
}

export function init(c: DeviceClient) {
  client = c

  handleEvent('getBundles', async (key: string, system?: boolean, query?: AppCatalogQuery) => {
    if (query?.connectionGeneration === undefined) throw new Error('HarmonyOS app device scope is unavailable')
    const scope: HarmonyAppScope = { platform: 'harmony', connectionGeneration: query.connectionGeneration }
    const owner = appRoute(key, scope)
    return { names: await getBundles(key, system, undefined, owner.shell), scope }
  })
  handleEvent('installBundle', (key: string, file: string, scope: HarmonyAppScope) =>
    installDesktopPackage(key, file, scope))
  handleEvent('uninstallBundle', uninstallDesktopPackage)
  handleEvent('getBundleInfos', async (key: string, names: string[], scope: HarmonyAppScope) =>
    getBundleInfos(key, names, undefined, appRoute(key, scope)))
  handleEvent('startBundle', async (key: string, name: string, ability: string, scope: HarmonyAppScope) =>
    startBundle(key, name, ability, undefined, appRoute(key, scope)))
  for (const [channel, command] of Object.entries({ stopBundle, cleanBundleData, cleanBundleCache })) {
    handleEvent(channel, async (key: string, name: string, scope: HarmonyAppScope) =>
      command(key, name, undefined, appRoute(key, scope)))
  }
  handleEvent('getTopBundle', getTopBundle)
}
