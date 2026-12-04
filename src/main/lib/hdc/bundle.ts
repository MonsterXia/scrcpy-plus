import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { IBundleInfo } from 'common/types'
import type { DeviceClient } from './serverPort'
import { handleEvent } from 'share/main/lib/util'
import { shell } from './base'
import { getBundles } from './bundleList'
import { isHarmonyBundleName } from './bundleName'
import { parseForegroundBundle } from './foregroundBundle'
import { getOnlineBundleInfo } from './onlineBundleInfo'
import log from 'share/common/log'
import { sendAll } from 'share/main/lib/window'

const logger = log('hdcBundle')

let client: DeviceClient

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
    apiTargetVersion?: unknown
    vendor?: unknown
  }
}

function parseBundleDump(output: string, bundleName: string) {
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
  context?: DeviceOperationContext
): Promise<IBundleInfo[]> {
  const read = (command: string) => shell(connectKey, command, context)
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
      const mainAbility = dump.mainEntry ? findLaunchAbility(dump) : undefined
      if (dump.mainEntry && mainAbility === undefined) {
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
        ...(mainAbility === undefined ? {} : { mainAbility }),
      })
    } catch (error) {
      logger.warn('Failed to read bundle info', connectKey, name, error)
    }
  }
  return infos
}

async function runBundleCommand(
  connectKey: string,
  words: string[],
  context?: DeviceOperationContext
) {
  // Automation needs a status from the device shell. Send the command once.
  const status = context ? `; printf '\\nSCRCPY_APP_EXIT:%s\\n' "$?"` : ''
  const output = await shell(connectKey, words.join(' ') + status, context)
  const failed = /^\s*(?:\[Fail\]|\[E\d{6}\]|error:|failed)/im.test(output)
  if (context && (failed || !/\nSCRCPY_APP_EXIT:0\r?\n?$/.test(output))) {
    throw new Error('Application operation success was not confirmed')
  }
  if (failed) throw new Error('Application operation failed')
}

function quoteLaunchArgument(value: string) {
  return "'" + value.split("'").join("'\"'\"'") + "'"
}

export async function startBundle(
  connectKey: string,
  bundleName: string,
  ability: string,
  context?: DeviceOperationContext
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(
    connectKey,
    ['aa', 'start', '-a', quoteLaunchArgument(ability), '-b', quoteLaunchArgument(bundleName)],
    context
  )
}

export async function stopBundle(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['aa', 'force-stop', bundleName], context)
}

export async function cleanBundleData(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['bm', 'clean', '-n', bundleName, '-d'], context)
}

export async function cleanBundleCache(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext
) {
  validateDesktopBundleName(bundleName, context)
  return runBundleCommand(connectKey, ['bm', 'clean', '-n', bundleName, '-c'], context)
}

async function changeInstalledBundle(
  connectKey: string,
  operation: 'install' | 'uninstall',
  operand: string,
  context?: DeviceOperationContext
) {
  if (!context) {
    const target = await client.getTarget(connectKey)
    await target[operation](operand)
    return
  }

  if (context.deviceKey !== connectKey || !context.host) {
    throw new Error('Device context mismatch')
  }
  const args = operation === 'install' ? ['install', '-r', operand] : ['uninstall', operand]
  const output = await context.host(args)
  if (!output.includes(operation + ' bundle successfully')) {
    const action = operation === 'install' ? 'Installation' : 'Uninstall'
    throw new Error(action + ' success was not confirmed')
  }
}

export async function installBundle(
  connectKey: string,
  hap: string,
  context?: DeviceOperationContext
) {
  await changeInstalledBundle(connectKey, 'install', hap, context)
  try {
    sendAll('bundleInstalled', connectKey)
  } catch (error) {
    logger.warn('Failed to notify windows after installation', error)
  }
}

export async function uninstallBundle(
  connectKey: string,
  bundleName: string,
  context?: DeviceOperationContext
) {
  validateDesktopBundleName(bundleName, context)
  return changeInstalledBundle(connectKey, 'uninstall', bundleName, context)
}

export const getTopBundle = async (connectKey: string, context?: DeviceOperationContext) => {
  return parseForegroundBundle(await shell(connectKey, 'aa dump -a', context))
}

export async function init(c: DeviceClient) {
  client = c

  handleEvent('getBundles', getBundles)
  handleEvent('installBundle', installBundle)
  handleEvent('getBundleInfos', getBundleInfos)
  handleEvent('startBundle', startBundle)
  handleEvent('stopBundle', stopBundle)
  handleEvent('cleanBundleData', cleanBundleData)
  handleEvent('cleanBundleCache', cleanBundleCache)
  handleEvent('uninstallBundle', uninstallBundle)
  handleEvent('getTopBundle', getTopBundle)
}
