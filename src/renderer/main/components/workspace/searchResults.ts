// SPDX-License-Identifier: MIT
import type { DeviceDiscovery, ITarget } from 'common/types'
import { t } from 'common/util'
import { isOverviewDevice, navigationGroups, type WorkspacePage } from '../../workspace'
import { connectionKey, indexedApps, type AppDestination } from '../application/appSearch'
import { deviceLabels } from '../devices/deviceProfiles'
import { platformNames } from './DeviceSwitcher'
import { pageLabel } from './pageLabel'
import { findGuides } from './searchGuides'
import { guideTopic, type GuideTopic } from './guideTopics'

interface SearchScope extends DeviceDiscovery { includeSystem: boolean }

export interface SearchResult {
  id: string
  title: string
  detail: string
  page: WorkspacePage
  device?: ITarget
  app?: AppDestination
  guide?: GuideTopic
}

function available(device: ITarget, { targets, errors }: DeviceDiscovery) {
  return isOverviewDevice(device) && !device.ambiguousIdentity && !errors.includes(device.platform) &&
    targets.filter(item => item.key === device.key).length === 1
}

export function searchResults(discovery: SearchScope, query: string) {
  const term = query.trim().toLowerCase()
  const includes = (text: string) => text.toLowerCase().includes(term)
  const results: SearchResult[] = []
  for (const page of ['devices', 'home', 'projects', 'quality', 'assistant', 'tools', 'settings'] as const) {
    const title = pageLabel(page, false, false)
    if (includes(title)) results.push({ id: page, page, title, detail: t('workspaceProduct') })
  }
  const labels = deviceLabels(discovery.targets.filter(isOverviewDevice))
  for (const { device, detail } of labels.values()) {
    if (!available(device, discovery)) continue
    const connection = connectionKey(device)
    const ios = device.platform === 'ios'
    const owner = platformNames[device.platform] + ' · ' + detail
    const overview = t('overview')
    if (includes(owner) || includes(overview)) {
      results.push({ id: JSON.stringify([connection, 'overview']), device, page: 'overview',
        title: detail, detail: platformNames[device.platform] + ' · ' + overview })
    }
    if ((device.state && device.state !== 'ready') || (ios && !device.state)) continue
    for (const group of navigationGroups) {
      for (const page of group.pages) {
        if (page === 'overview' || (ios && page === 'files')) continue
        const title = pageLabel(page, ios, device.platform === 'android')
        if (includes(title)) results.push({ id: JSON.stringify([connection, page]), device, page, title, detail: owner })
      }
    }
    if (!term) continue
    for (const app of indexedApps(connection)) {
      if (app.system && !discovery.includeSystem) continue
      if (!includes(app.name) && !includes(app.id)) continue
      results.push({ id: JSON.stringify([connection, 'app', app.user, app.id]), page: 'application',
        title: app.name, detail: owner + ' · ' + app.id, app: { ...app, connection }, device })
    }
  }
  // Preserve the existing order and identities for tools, devices and apps.
  for (const key of findGuides(query)) {
    const guide = guideTopic(key)
    const { page, title } = guide
    const category = t('searchGuideCategory')
    if (key === 'ports' || key === 'remote') {
      const start = results.length
      for (const { device, detail } of labels.values()) {
        if (device.platform !== 'harmony' || device.state !== 'ready' || !available(device, discovery)) continue
        results.push({ id: JSON.stringify(['guide', key, connectionKey(device)]), device, page, title,
          detail: category + ' · ' + platformNames.harmony + ' · ' + detail, guide: { ...guide, target: key } })
      }
      if (results.length !== start) continue
    }
    results.push({ id: JSON.stringify(['guide', key]), guide, page, title,
      detail: guide.target ? category + ' · ' + pageLabel(page, false, false) : category })
  }
  return results
}

function stillAvailable(result: SearchResult, discovery: DeviceDiscovery) {
  const { device, app } = result
  if (!device) return true
  const current = discovery.targets.find(item => item.key === device.key)
  return !!current && available(current, discovery) && connectionKey(current) === connectionKey(device) &&
    current.state === device.state && (!app || indexedApps(app.connection).some(
      item => item.id === app.id && item.user === app.user && item.name === app.name))
}

// Check both the latest provider response and the live renderer inventory.
// Never resolve by display name or use the workspace's fallback selection.
export async function verifyResult(result: SearchResult, current: () => SearchScope) {
  const { device, app } = result
  if (!device) return true
  const before = current()
  if (!stillAvailable(result, before) || (app?.system && !before.includeSystem)) return false
  if (app) {
    if (device.platform === 'ios') {
      const apps = await main.runIosWorkspace(device.key, { op: 'apps' }, window.crypto.randomUUID())
      if (!apps.some(row => row.bundleId === app.id)) return false
    } else {
      const { names, scope } = await main.getBundles(device.key, before.includeSystem, {
        androidUserId: app.user, connectionGeneration: device.connectionGeneration,
      })
      if (scope.platform !== device.platform || scope.androidUserId !== app.user || !names.includes(app.id)) return false
    }
  }
  const fresh = await main.getDevices()
  const after = current()
  return (!app || device.platform === 'ios' || before.includeSystem === after.includeSystem) &&
    stillAvailable(result, fresh) && stillAvailable(result, after)
}
