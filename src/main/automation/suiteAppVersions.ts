// SPDX-License-Identifier: MIT
import { malformed, type PhoneRequest } from '../../automation/phoneSession'
import { maxSaved } from '../../common/automation/desktopWorkflow'
import type { SuiteApp } from '../../common/automation/environmentSuite'
import { appliesTo, phonePlatforms, type PhonePlatform } from '../../common/automation/phone'
import { AutomationFault, checkContext, invalid, isRecord, type AutomationContext } from '../../common/automation/protocol'
import { versionEvidence } from '../../common/automation/smoke'
import { parseDevices, parseWorkflow, type Workflow } from '../../common/automation/workflow'
import { mappedApp } from '../../common/automation/workflowProject'
import { variableTarget, workflowConnection } from '../../common/automation/workflowRetry'

function suiteApps(scripts: Workflow[]) {
  if (!Array.isArray(scripts) || !scripts.length || scripts.length > maxSaved) invalid()
  const apps = new Map<PhonePlatform, Map<string, string>>(phonePlatforms.map(platform => [platform, new Map()]))
  for (const value of scripts) {
    const { project, steps } = parseWorkflow(value)
    if (steps.some(step => 'name' in step || (!project && 'resourceId' in step))) invalid()
    for (const [platform, mappings] of apps) {
      const applicable = steps.filter(step => appliesTo(step, platform))
      if (!applicable.length) continue
      // Even a script that only observes the current page can test a declared app.
      const aliases = new Set(Object.keys(project?.apps ?? {}))
      for (const step of applicable) if ('app' in step) aliases.add(step.app)
      for (const alias of aliases) {
        const bundle = mappedApp(project, alias, platform) ?? ''
        if (mappings.has(alias) && mappings.get(alias) !== bundle) invalid()
        mappings.set(alias, bundle)
      }
    }
  }
  return apps
}

function changed(): never {
  throw new AutomationFault('NOT_FOUND', 'Suite selection changed')
}

function androidInventory(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.bundles) || typeof value.androidUserId !== 'number' ||
      !Number.isInteger(value.androidUserId) || value.androidUserId < 0 || value.androidUserId > 2147483647) malformed()
  return { bundles: value.bundles, androidUserId: value.androidUserId }
}

function installedVersion(info: unknown, bundle: string) {
  if (!isRecord(info) || info.bundleName !== bundle || (info.bundleId !== undefined && info.bundleId !== bundle)) return
  const version = versionEvidence({ version: info.versionName })?.version
  if (version && !/^(null|undefined|unknown|none)$/i.test(version)) return version
}

export async function suiteAppVersions(
  call: PhoneRequest, context: AutomationContext, scripts: Workflow[], devices: string[], variableTargets: string[],
): Promise<SuiteApp[]> {
  const keys = parseDevices(devices)
  if (!Array.isArray(variableTargets) || variableTargets.length !== keys.length ||
      new Set(variableTargets).size !== keys.length ||
      Array.from(variableTargets).some(target => typeof target !== 'string' || !target.trim())) invalid()
  const apps = suiteApps(scripts)
  const snapshot = () => JSON.stringify([scripts, devices, variableTargets])
  const original = snapshot()
  const discover = async () => {
    checkContext(context)
    const result = await call('devices.list', {}, context)
    checkContext(context)
    if (!isRecord(result) || !Array.isArray(result.devices)) malformed()
    if (snapshot() !== original) changed()
    return keys.map((device, index) => {
      const target = workflowConnection(result.devices, device)
      if (!target || variableTarget(result.devices, device) !== variableTargets[index]) changed()
      return { device, platform: target.platform as PhonePlatform }
    })
  }

  // An unsupported metadata read can leave a version unknown. Never turn
  // cancellation, authorization failures or a lost device into an empty result.
  const read = async (op: 'apps.list' | 'apps.info', params: Record<string, unknown>) => {
    checkContext(context)
    try {
      return await call(op, params, context)
    } catch (error) {
      if (!isRecord(error) || (error.code !== 'UNAVAILABLE' && error.code !== 'UNSUPPORTED')) throw error
    }
  }

  const rows: SuiteApp[] = []
  for (const { device, platform } of await discover()) {
    const mappings = apps.get(platform)!
    const android = platform === 'android'
    const versions = new Map<string, string | undefined>()
    let androidUserId: number | undefined
    if ([...mappings.values()].some(Boolean)) {
      const list = await read('apps.list', android ? { device, withAndroidUser: true } : { device })
      const profile = android && list !== undefined ? androidInventory(list) : undefined
      androidUserId = profile?.androidUserId
      const bundles = profile?.bundles ?? list
      for (const bundle of new Set(mappings.values())) {
        if (!bundle || !Array.isArray(bundles) || !bundles.includes(bundle)) continue
        const params = android ? { device, bundle, androidUserId } : { device, bundle }
        const info = await read('apps.info', params)
        if (android && isRecord(info) && info.androidUserId !== undefined && info.androidUserId !== androidUserId) changed()
        versions.set(bundle, installedVersion(info, bundle))
      }
      if (androidUserId !== undefined) {
        checkContext(context)
        const after = androidInventory(await call('apps.list', { device, withAndroidUser: true, androidUserId }, context))
        if (after.androidUserId !== androidUserId) changed()
        for (const bundle of versions.keys()) if (!after.bundles.includes(bundle)) versions.delete(bundle)
      }
      await discover()
    }
    for (const [alias, bundle] of mappings) {
      const version = versions.get(bundle)
      rows.push({ device, platform, alias, bundle, ...(version && { version }),
        ...(androidUserId !== undefined && { androidUserId }) })
    }
  }
  return rows
}
