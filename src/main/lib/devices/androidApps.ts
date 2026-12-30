import type { Adb } from '@yume-chan/adb'
import type { IBundleInfo } from 'common/types'
import { type AndroidTarget, withAndroidAdb } from './android'
import { readAndroidShell } from './androidShell'
import { readPackageMetadata } from './androidAppMetadata'

const packagePattern = /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)*$/

export function packageArgument(value: string) {
  if (typeof value !== 'string' || !packagePattern.test(value))
    throw new Error('Invalid Android package name')
  return value
}

export async function shell(adb: Adb, command: string, timeout = 15000, signal?: AbortSignal) {
  // The exec protocol is available on older devices but omits the exit code.
  const output = await readAndroidShell(adb,
    `${command}; printf '\\nSCRCPY_EXIT:%d\\n' "$?"`, 8 * 1024 * 1024, timeout, signal)
  const status = /\nSCRCPY_EXIT:(\d+)\r?\n?$/.exec(output)
  if (!status || status[1] !== '0') throw new Error('Android command failed')
  return output.slice(0, status.index).trim()
}

export async function currentUser(adb: Adb, signal?: AbortSignal, expected?: string) {
  const user = await shell(adb, 'am get-current-user', undefined, signal)
  if (!/^\d+$/.test(user)) throw new Error('Cannot determine active Android user')
  if (expected !== undefined && user !== expected) throw new Error('Active Android user changed')
  return user
}

function parsePackages(output: string) {
  const packages = new Map<string, string | undefined>()
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue
    const match = /^package:(\S+?)(?:\s+uid:\s*(\d+))?\s*$/.exec(line)
    if (!match || !packagePattern.test(match[1]) || (packages.has(match[1]) && packages.get(match[1]) !== match[2]))
      throw new Error('Unexpected Android package list')
    packages.set(match[1], match[2])
  }
  return packages
}

// A name prefix is insufficient for custom processes or packages sharing a UID.
export async function uniquePackageUid(adb: Adb, user: string, name: string, signal: AbortSignal) {
  if (!/^\d+$/.test(user)) throw new Error('Invalid Android user')
  const packages = parsePackages(await shell(adb, `pm list packages -U --user ${user}`, 5000, signal))
  const uid = packages.get(name)
  if (!uid || !Number.isSafeInteger(Number(uid)) || Math.floor(Number(uid) / 100000) !== Number(user))
    return
  for (const [pkg, other] of packages) {
    if (!other || (pkg !== name && Number(other) === Number(uid))) return
  }
  return uid
}

export function androidGetBundles(key: AndroidTarget, system = true, expectedUser?: string) {
  return androidGetBundleCatalog(key, system, expectedUser).then(({ names }) => names)
}

export function androidGetBundleCatalog(key: AndroidTarget, system = true, expectedUser?: string) {
  return withAndroidAdb(key, async (adb, lease) => {
    const user = await currentUser(adb, undefined, expectedUser)
    const output = await shell(adb, `pm list packages${system ? '' : ' -3'} --user ${user}`)
    return { names: [...parsePackages(output).keys()].sort(), scope: { platform: 'android' as const, androidUserId: user, connectionGeneration: lease.generation } }
  })
}

async function supportsCacheOnly(adb: Adb, signal?: AbortSignal) {
  const help = await shell(adb, 'pm help', undefined, signal)
  return /^\s*(?:pm\s+)?clear\s+[^\n]*\[--cache-only\]/m.test(help)
}

function packageBlock(name: string, dump: string, strict = false) {
  const sections = dump.split(/^Packages:\s*$/m)
  const packages = sections[1]
  if (!packages) throw new Error('Missing Android package metadata')
  const blocks = packages.trimStart().split(/\n(?=\S| {2}Package \[)/)
  if (strict && (sections.length !== 2 || blocks[1]?.startsWith('  Package [')))
    throw new Error('Ambiguous Android package metadata')
  const block = blocks[0]
  if (!block.startsWith(`Package [${name}]`))
    throw new Error('Android package metadata does not match requested package')
  return block
}

function installedPackage(block: string, user: string) {
  const [header, ...users] = block.split(/^\s*User (\d+):/m)
  const states = users.filter((_, index) => index % 2 === 1 && users[index - 1] === user)
  const flags = states[0]?.split(/\r?\n/, 1)[0].match(/\binstalled=\S+/g)
  if (states.length !== 1 || flags?.length !== 1 || flags[0] !== 'installed=true')
    throw new Error('Android package is not installed for the selected user')
  return { header, userState: states[0] }
}

export async function requireDebugApp(adb: Adb, name: string, user: string, signal: AbortSignal) {
  const dump = await shell(adb, `dumpsys package ${packageArgument(name)}`, 5000, signal)
  const { header } = installedPackage(packageBlock(name, dump, true), user)
  const flags = header.match(/^\s*(?:pkgFlags|flags)=\[([^\]]*)\]/m)?.[1] ?? ''
  if (!/\bDEBUGGABLE\b/.test(flags) || /\b(?:SYSTEM|UPDATED_SYSTEM_APP)\b/.test(flags))
    throw Error('A non-system debug build is required')
}

function parseBundle(name: string, block: string, user: string, supportsCleanCache: boolean): IBundleInfo {
  const { header, userState } = installedPackage(block, user)
  const installedAt = userState.match(/\bfirstInstallTime=([^\r\n]+)/)?.[1]
    || header.match(/\bfirstInstallTime=([^\r\n]+)/)?.[1]
  const flags = block.match(/^\s*(?:pkgFlags|flags)=\[([^\]]*)\]/m)?.[1]
  return {
    bundleName: name, label: name, icon: '', vendor: '', releaseType: '',
    versionName: block.match(/^\s*versionName=(.+)$/m)?.[1]?.trim() || '',
    apiTargetVersion: Number(block.match(/\btargetSdk=(\d+)/)?.[1]) || 0,
    system: /\bSYSTEM\b/.test(flags || ''),
    installTime: installedAt ? Date.parse(installedAt.trim().replace(' ', 'T')) || 0 : 0,
    supportsCleanCache,
  }
}

// Read directly on the pinned lease. A different active user invalidates
// the whole result, including when the package is installed for both users.
export async function readInstalledApk(adb: Adb, user: string, identifier: string, signal: AbortSignal) {
  if (await currentUser(adb, signal) !== user) return { userChanged: true }
  const dump = await shell(adb, `dumpsys package ${packageArgument(identifier)}`, undefined, signal)
  if (await currentUser(adb, signal) !== user) return { userChanged: true }
  const block = packageBlock(identifier, dump, true)
  const { header } = installedPackage(block, user)
  const names = [...header.matchAll(/^\s*versionName=(.*)$/gm)]
  const codes = [...header.matchAll(/^\s*versionCode=(\S*).*$/gm)]
  const version = names[0]?.[1] === 'null' ? '' : names[0]?.[1] ?? ''
  const versionCode = codes[0]?.[1]
  if (names.length > 1 || codes.length > 1 ||
      version.length > 1024 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(version) ||
      (versionCode !== undefined && !/^\d{1,20}$/.test(versionCode)))
    throw new Error('Invalid Android version evidence')
  return { installed: { identifier, version, versionCode } }
}

export function isActivity(name: string, component: string) {
  return typeof component === 'string' && component.startsWith(`${name}/`) &&
    /^\.?[\w$]+(?:\.[\w$]+)*$/.test(component.slice(name.length + 1))
}

async function resolveActivity(adb: Adb, name: string, user: string, signal?: AbortSignal) {
  const resolver = await shell(adb,
    `cmd package resolve-activity --brief --user ${user} -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p ${name}`,
    undefined, signal,
  ).catch(() => '')
  signal?.throwIfAborted()
  return resolver.split(/\r?\n/).map(line => line.trim()).find(line => isActivity(name, line))
}

function mapPackageRecord(record: unknown, names: string[], supportsCleanCache: boolean): IBundleInfo {
  if (!record || typeof record !== 'object') throw new Error('Missing Android package')
  const fields = record as Record<string, unknown>
  const name = fields.bundleName
  if (typeof name !== 'string' || !names.includes(name) || typeof fields.system !== 'boolean')
    throw new Error('Unexpected Android package')
  const png = fields.png
  const icon = typeof png === 'string' && png.length < 40000 && /^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(png)
    ? `data:image/png;base64,${png}` : ''
  return {
    bundleName: name,
    label: typeof fields.label === 'string' && fields.label.trim() ? fields.label.trim() : name,
    system: fields.system,
    versionName: typeof fields.versionName === 'string' ? fields.versionName : '',
    installTime: typeof fields.installTime === 'number' ? fields.installTime : 0,
    apiTargetVersion: typeof fields.apiTargetVersion === 'number' ? fields.apiTargetVersion : 0,
    launchEntry: typeof fields.mainAbility === 'string' && isActivity(name, fields.mainAbility) ? fields.mainAbility : undefined,
    icon, supportsCleanCache, vendor: '', releaseType: '',
  }
}

export function androidGetBundleInfos(key: AndroidTarget, names: string[], signal?: AbortSignal, expectedUser?: string) {
  const packages = names.map(packageArgument)
  return withAndroidAdb(key, async (adb, lease) => {
    const user = await currentUser(adb, signal, expectedUser)
    lease.assertCurrent()
    const cacheOnly = await supportsCacheOnly(adb, signal).catch(() => false)
    signal?.throwIfAborted()
    const infos: IBundleInfo[] = []
    for (let start = 0; start < packages.length; start += 64) {
      const batch = packages.slice(start, start + 64)
      const deadline = AbortSignal.timeout(45000)
      const helperSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
      try {
        const records = await readPackageMetadata(adb, user, batch, helperSignal)
        helperSignal.throwIfAborted()
        const seen = new Set<string>()
        const fromDevice = records.map(record => {
          const info = mapPackageRecord(record, batch, cacheOnly)
          if (seen.has(info.bundleName)) throw new Error('Duplicate Android package metadata')
          seen.add(info.bundleName)
          return info
        })
        infos.push(...fromDevice)
        continue
      } catch {
        helperSignal.throwIfAborted()
        // Some OEMs restrict app_process. Keep the package-manager shell path
        // available when the helper cannot run on this device.
      }
      for (const name of batch) {
        try {
          const dump = await shell(adb, `dumpsys package ${name}`, undefined, signal)
          const info = parseBundle(name, packageBlock(name, dump), user, cacheOnly)
          info.launchEntry = await resolveActivity(adb, name, user, signal)
          infos.push(info)
        } catch {
          signal?.throwIfAborted()
          // Packages can disappear between enumeration and a metadata request.
          // The applications panel reports the missing records alongside successful ones.
        }
      }
    }
    return infos
  }, signal)
}

export function androidStartBundle(key: AndroidTarget, name: string, activity: string, beforeWrite?: () => void, expectedUser?: string, signal?: AbortSignal) {
  packageArgument(name)
  if (!isActivity(name, activity)) throw new Error('Invalid Android activity')
  return startActivity(key, name, activity, beforeWrite, expectedUser, signal)
}

// Resolve the launcher on the same attachment and user as the eventual write.
// No metadata helper, uploaded JAR or activity name from a saved shortcut.
export function androidStartFavorite(
  target: { key: string; androidAttachment: number }, name: string, user: string,
  beforeWrite: () => void, signal: AbortSignal,
) {
  return startActivity(target, packageArgument(name), undefined, beforeWrite, user, signal)
}

function startActivity(
  key: AndroidTarget, name: string, activity: string | undefined, beforeWrite?: () => void,
  expectedUser?: string, signal?: AbortSignal,
) {
  return withAndroidAdb(key, async (adb, lease) => {
    const user = await currentUser(adb, signal, expectedUser)
    const entry = activity ?? await resolveActivity(adb, name, user, signal)
    if (!entry) throw new Error('Missing Android activity')
    if (lease.verifyAttachment) {
      await lease.verifyAttachment()
      // Enumeration can take time. Recheck the user on the pinned transport.
      await currentUser(adb, signal, user)
    }
    lease.assertCurrent()
    beforeWrite?.()
    const output = await shell(adb, `am start --user ${user} -n '${entry}'`, undefined, signal)
    if (!/^Starting: Intent\b/m.test(output) || /^\s*(?:Error|Exception|SecurityException)\b/im.test(output))
      throw new Error('Android activity launch failed')
  }, signal)
}

export function androidStopBundle(key: AndroidTarget, name: string, beforeWrite?: () => void, expectedUser?: string) {
  packageArgument(name)
  return withAndroidAdb(key, async (adb, lease) => {
    const user = await currentUser(adb, undefined, expectedUser)
    lease.assertCurrent()
    beforeWrite?.()
    const output = await shell(adb, `am force-stop --user ${user} ${name}`)
    if (output) throw new Error('Android force-stop failed')
  })
}

export class AndroidCacheUnsupportedError extends Error {
  constructor() { super('Per-app cache clearing is unavailable') }
}

async function managePackage(key: AndroidTarget, name: string, action: 'clear' | 'clear-cache' | 'uninstall', beforeWrite?: () => void, expectedUser?: string) {
  packageArgument(name)
  await withAndroidAdb(key, async (adb, lease) => {
    if (action === 'clear-cache' && !(await supportsCacheOnly(adb)))
      throw new AndroidCacheUnsupportedError()
    const user = await currentUser(adb, undefined, expectedUser)
    const command = action === 'clear-cache' ? 'clear --cache-only' : action
    lease.assertCurrent()
    beforeWrite?.()
    const output = await shell(adb, `pm ${command} --user ${user} ${name}`, 60000)
    if (output !== 'Success') throw new Error('Android package operation failed')
  })
}

export const androidCleanBundleData = (key: AndroidTarget, name: string, beforeWrite?: () => void, expectedUser?: string) => managePackage(key, name, 'clear', beforeWrite, expectedUser)
export const androidCleanBundleCache = (key: AndroidTarget, name: string, beforeWrite?: () => void, expectedUser?: string) => managePackage(key, name, 'clear-cache', beforeWrite, expectedUser)
export const androidUninstallBundle = (key: AndroidTarget, name: string, beforeWrite?: () => void, expectedUser?: string) => managePackage(key, name, 'uninstall', beforeWrite, expectedUser)

export function androidGetProcesses(key: string) {
  return androidGetProcessCatalog(key).then(({ rows }) => rows)
}

export function androidGetProcessCatalog(key: string, expectedUser?: string) {
  return withAndroidAdb(key, async (adb, lease) => {
    const user = await currentUser(adb, undefined, expectedUser)
    const scope = { platform: 'android' as const, androidUserId: user, connectionGeneration: lease.generation }
    const output = await shell(adb, 'ps -A -o PID,UID,USER,PCPU,TIME,RSS,NAME 2>/dev/null || ps')
    const [header, ...lines] = output.split(/\r?\n/)
    if (!/^\s*PID\s+UID\s+USER\s+(?:PCPU|%CPU)\s+TIME\s+RSS\s+NAME\s*$/.test(header)) {
      // Older toolbox versions have a fixed table and no numeric UID column.
      // Display the available values without associating a package by name alone.
      const fields = header.trim().split(/\s+/)
      const pid = fields.indexOf('PID'), userName = fields.indexOf('USER'), rss = fields.indexOf('RSS')
      if (pid < 0 || userName < 0 || fields.at(-1) !== 'NAME')
        throw new Error('Unexpected Android process table')
      const rows = lines.flatMap(line => {
        const values = line.trim().split(/\s+/)
        if (!/^\d+$/.test(values[pid])) return []
        return [{ pid: values[pid], name: values.at(-1)!, user: values[userName],
          res: /^\d+$/.test(values[rss]) ? `${values[rss]}K` : '' }]
      })
      return { rows, scope }
    }

    const packages = await shell(adb, `pm list packages -U --user ${user}`)
      .then(parsePackages).catch(() => new Map<string, string>())
    const rows = lines.flatMap(line => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
      if (!match) return []
      const [, pid, uid, userName, cpu, cpuTime, rss, name] = match
      const pkg = name.split(':')[0]
      const bundleName = packages.get(pkg) === uid ? pkg : undefined
      return [{ pid, name, uid, user: userName, '%cpu': cpu, 'time+': cpuTime, res: `${rss}K`, bundleName }]
    })
    return { rows, scope }
  })
}
