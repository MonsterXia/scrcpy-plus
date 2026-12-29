// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'
import { bindHdcRoute } from '../hdc/base'
import { notifyApplicationListChanged, parseBundleDump } from '../hdc/bundle'
import { isHarmonyBundleName } from '../hdc/bundleName'
import { runHostCommand } from '../hdc/hostCommand'
import type { DeploymentAdapter } from './deployment'
import { assertUniqueJsonKeys, readHap } from './hap'

function route({ key, connectionGeneration }: ITarget) {
  if (!connectionGeneration || !Number.isSafeInteger(connectionGeneration) || connectionGeneration < 1)
    throw Error('Missing HDC generation')
  return bindHdcRoute(key, connectionGeneration)
}

function buildNumber(value: unknown) {
  if (value === undefined) return
  if ((typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
      (typeof value === 'string' && /^\d{1,16}$/.test(value))) return String(value)
  throw Error('Invalid HAP build number')
}

async function installedHap(owner: ReturnType<typeof route>, identifier: string) {
  if (!isHarmonyBundleName(identifier)) throw Error('Invalid HAP identifier')
  const output = await owner.shell('bm dump -n ' + identifier)
  owner.assertCurrent()
  const { app, dump } = parseBundleDump(output, identifier)
  assertUniqueJsonKeys(output.slice(output.indexOf('{')))
  const version = app.versionName === undefined ? dump.versionName : app.versionName
  const versionCode = buildNumber(app.versionCode) ?? buildNumber(dump.versionCode)
  if ((app.bundleName !== identifier && dump.name !== identifier) ||
      typeof version !== 'string' || version.length > 255 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(version) ||
      (dump.versionName !== undefined && dump.versionName !== version) ||
      (dump.versionCode !== undefined && buildNumber(dump.versionCode) !== versionCode))
    throw Error('Invalid HAP version evidence')
  return { identifier, version, versionCode }
}

export const harmonyDeployment: DeploymentAdapter = {
  extension: '.hap',
  read: readHap,
  async inspect(target) {
    route(target).assertCurrent()
    return {}
  },
  async readInstalled(target, metadata) {
    return { installed: await installedHap(route(target), metadata.identifier) }
  },
  async install({ target, source, metadata, check, cancelled }) {
    const { key } = target
    let dispatched = false
    try {
      const owner = route(target)
      check()
      owner.assertCurrent()
      dispatched = true
      // Bound this client's lifetime, including cleanup, independently of staging.
      const output = await runHostCommand(owner.endpoint, key, ['install', '-r', source], {
        clientId: 'project-deployment', signal: owner.signal, deadline: Date.now() + 150000,
      })
      owner.assertCurrent()
      if (!/\binstall bundle successfully\b/.test(output)) {
        if (/signature|signing|certificate|provision/i.test(output)) return 'signature'
        return /install (?:bundle )?failed|install(?:ation)? rejected/i.test(output) ? 'rejected' : 'unknown'
      }
      notifyApplicationListChanged(key)
      const installed = await installedHap(owner, metadata.identifier)
      return installed.version === metadata.version && installed.versionCode === metadata.versionCode
        ? 'success' : 'unknown'
    } catch {
      if (!dispatched) return cancelled() ? 'cancelled' : 'disconnected'
      return 'unknown'
    }
  },
}
