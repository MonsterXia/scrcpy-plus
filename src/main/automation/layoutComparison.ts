// SPDX-License-Identifier: MIT
import { createPhoneIdentity } from '../../automation/clientIdentity'
import { projectLayout } from '../../automation/projectLayout'
import type { PhoneRequest } from '../../automation/phoneSession'
import { verifyLayout, type LayoutPage, type LayoutReason } from '../../common/automation/layoutComparison'
import { AutomationFault, checkContext, invalid, isRecord } from '../../common/automation/protocol'
import { parseDevices } from '../../common/automation/workflow'
import { mappedApp, mappedControl, parseProject } from '../../common/automation/workflowProject'
import { groupConnection } from '../../common/automation/workflowRetry'
import { phonePlatforms, type PhonePlatform } from '../../common/automation/phone'

function parseComparison(value: Record<string, unknown>) {
  const project = parseProject(value.project)
  const devices = parseDevices(value.devices)
  const { connections, app, anchor, controls } = value
  const known = (key: unknown): key is string =>
    typeof key === 'string' && Object.hasOwn(project.controls ?? {}, key)
  if (devices.length < 2 || !Array.isArray(connections) || connections.length !== devices.length ||
      Array.from(connections).some(item => typeof item !== 'string' || item.length > 4096) ||
      typeof app !== 'string' || !Object.hasOwn(project.apps, app) || !known(anchor) ||
      !Array.isArray(controls) || !controls.length || controls.length >= Object.keys(project.controls!).length ||
      new Set(controls).size !== controls.length || Array.from(controls).some(key => key === anchor || !known(key))) invalid()
  return { project, app, anchor, devices, controls: [...controls] as string[], connections: [...connections] as string[] }
}

function requestId(id: unknown) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) invalid()
  return id
}

interface PageTarget {
  device: string
  platform: PhonePlatform
  appId: string
}

// A comparison observes already open pages. It never enters the workflow
// runner, acquires a mirror lease or stores a hierarchy in a report.
export class LayoutComparison {
  private pending?: { id: string; abort: AbortController }

  get busy() { return !!this.pending }

  reset() {
    this.pending?.abort.abort()
    this.pending = undefined
  }

  cancel(id: unknown) {
    if (requestId(id) === this.pending?.id) this.reset()
  }

  async read(value: Record<string, unknown>, call: PhoneRequest, ready: () => Promise<boolean>) {
    const id = requestId(value.requestId)
    const { project, app, anchor, devices, controls, connections } = parseComparison(value)
    if (this.pending) throw new AutomationFault('BUSY', 'Already comparing pages')
    const abort = new AbortController()
    this.pending = { id, abort }
    const context = { ...createPhoneIdentity('workflow'), signal: abort.signal, deadline: Date.now() + 30000 }
    const read = async (op: 'devices.list' | 'apps.top' | 'layout.dump', device?: string) => {
      checkContext(context)
      const result = await call(op, device ? { device, ...(op === 'layout.dump' && { withDisplay: true }) } : {}, context)
      checkContext(context)
      return result
    }
    const discover = async () => {
      const result = await read('devices.list').catch(() => undefined)
      if (isRecord(result) && Array.isArray(result.devices)) return result.devices
    }
    try {
      const inventory = await ready().catch(() => false) ? await discover() : undefined
      const onPage = async ({ device, appId }: PageTarget) => {
        const top = await read('apps.top', device)
        return isRecord(top) && top.name === appId
      }
      const targets = await Promise.all(devices.map(async (device, i): Promise<PageTarget | LayoutPage> => {
        const target = inventory?.find(d => isRecord(d) && d.key === device)
        const platform: PhonePlatform | undefined = phonePlatforms.find(p => p === target?.platform)
        const verify = (reason: LayoutReason) => ({ device, platform, ...verifyLayout(controls, reason) })
        if (!platform) return verify('unavailable')
        if (!connections[i] || groupConnection(inventory, device) !== connections[i]) return verify('changed')
        const appId = mappedApp(project, app, platform)
        if (!appId || !mappedControl(project, anchor, platform)) return verify('unmapped')
        const page = { device, platform, appId }
        try {
          return await onPage(page) ? page : verify('page')
        } catch {
          return verify('unavailable')
        }
      }))
      // Foreground reads can queue behind another operation. Recheck the
      // entire selection before asking for any potentially sensitive tree.
      const current = targets.some(target => 'appId' in target) ? await discover() : undefined
      const pages = await Promise.all(targets.map(async (target, i): Promise<LayoutPage> => {
        if ('cells' in target) return target
        const { device, platform, appId } = target
        const verify = (reason: LayoutReason) => ({ device, platform, ...verifyLayout(controls, reason) })
        if (!current || groupConnection(current, device) !== connections[i])
          return verify(current ? 'changed' : 'unavailable')
        try {
          const result = await read('layout.dump', device)
          if (!await onPage(target)) return verify('page')
          const selectors = new Map([anchor, ...controls].map(key => [key, mappedControl(project, key, platform)]))
          const { orientation, cells } = projectLayout(platform, appId, selectors, anchor, result, device)
          return { device, platform, orientation, cells: Object.fromEntries(controls.map(key => [key, cells[key]])) }
        } catch {
          return verify('unavailable')
        }
      }))
      const latest = pages.some(page => page.orientation) ? await discover() : undefined
      if (abort.signal.aborted) throw new AutomationFault('CANCELLED', 'Comparison cancelled')
      // Failures and replaced connections cannot set the reference orientation.
      let reference: LayoutPage['orientation']
      return pages.map((page, i) => {
        if (!page.orientation) return page
        const { device, platform } = page
        if (!latest || groupConnection(latest, device) !== connections[i])
          return { device, platform, ...verifyLayout(controls, latest ? 'changed' : 'unavailable') }
        reference ??= page.orientation
        if (page.orientation !== reference)
          return { device, platform, ...verifyLayout(controls, 'orientation') }
        return page
      })
    } finally {
      if (this.pending?.abort === abort) this.pending = undefined
    }
  }
}
