// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'
import { bindHdcRoute } from '../hdc/base'
import { notifyApplicationListChanged, parseBundleDump } from '../hdc/bundle'
import { runHostCommand } from '../hdc/hostCommand'
import type { DeploymentAdapter } from './deployment'
import { readHap } from './hap'

function route({ key, connectionGeneration }: ITarget) {
  if (!connectionGeneration || !Number.isSafeInteger(connectionGeneration) || connectionGeneration < 1)
    throw Error('Missing HDC generation')
  return bindHdcRoute(key, connectionGeneration)
}

export const harmonyDeployment: DeploymentAdapter = {
  extension: '.hap',
  read: readHap,
  async inspect(target) {
    route(target).assertCurrent()
    return {}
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
      const id = metadata.identifier
      const { app, dump } = parseBundleDump(await owner.shell('bm dump -n ' + id), id)
      owner.assertCurrent()
      return (app.bundleName === id || dump.name === id) && app.versionName === metadata.version &&
        (app.versionCode === undefined || String(app.versionCode) === metadata.versionCode)
        ? 'success' : 'unknown'
    } catch {
      if (!dispatched) return cancelled() ? 'cancelled' : 'disconnected'
      return 'unknown'
    }
  },
}
