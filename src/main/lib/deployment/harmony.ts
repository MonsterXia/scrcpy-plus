// SPDX-License-Identifier: MIT
import type { HarmonyAppScope, ITarget } from '../../../common/types'
import { bindHdcRoute, HdcConnectionChanged } from '../hdc/base'
import { installDesktopPackage, parseBundleDump } from '../hdc/bundle'
import type { DeploymentAdapter } from './deployment'
import { readHap } from './hap'

function scopeOf({ connectionGeneration }: ITarget): HarmonyAppScope {
  if (!connectionGeneration || !Number.isSafeInteger(connectionGeneration) || connectionGeneration < 1)
    throw Error('Missing HDC generation')
  return { platform: 'harmony', connectionGeneration }
}

export const harmonyDeployment: DeploymentAdapter = {
  extension: '.hap',
  read: readHap,
  async inspect(target) {
    bindHdcRoute(target.key, scopeOf(target).connectionGeneration).assertCurrent()
    return {}
  },
  async install({ target, source, metadata, check, cancelled }) {
    const { key } = target
    let dispatched = false
    let verifying = false
    try {
      const scope = scopeOf(target)
      const owner = bindHdcRoute(key, scope.connectionGeneration)
      const result = await installDesktopPackage(key, source, scope, () => {
        check()
        owner.assertCurrent()
        dispatched = true
      })
      if (result === 'connection-changed') return 'disconnected'
      verifying = true
      owner.assertCurrent()
      const id = metadata.identifier
      const { app, dump } = parseBundleDump(await owner.shell('bm dump -n ' + id), id)
      owner.assertCurrent()
      return (app.bundleName === id || dump.name === id) && app.versionName === metadata.version &&
        (app.versionCode === undefined || String(app.versionCode) === metadata.versionCode)
        ? 'success' : 'unknown'
    } catch (error) {
      if (!dispatched) return cancelled() ? 'cancelled' : 'disconnected'
      if (verifying || error instanceof HdcConnectionChanged) return 'unknown'
      const message = error instanceof Error ? error.message : ''
      if (/signature|signing|certificate|provision/i.test(message)) return 'signature'
      return /install (?:bundle )?failed|install(?:ation)? rejected/i.test(message) ? 'rejected' : 'unknown'
    }
  },
}
