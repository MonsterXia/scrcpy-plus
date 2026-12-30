// SPDX-License-Identifier: MIT
import { clientRole } from '../../automation/clientIdentity'
import { validLinkRequest, type LinkRequest, type LinkResult } from '../../common/appLinks'
import { AutomationFault, checkContext, type AutomationContext } from '../../common/automation/protocol'
import { bindWorkflowTarget } from '../../common/automation/workflowRetry'
import type { DeviceDiscovery, ITarget } from '../../common/types'
import { waitForRead } from './adapters/waitForRead'
import type { AutomationController } from './controller'
import type { createAutomationService } from './service'

function workflowOnly(context: AutomationContext) {
  if (clientRole(context) !== 'workflow') throw new AutomationFault('UNAUTHORIZED', 'A workflow client is required')
  checkContext(context)
}

function bounded(context: AutomationContext) {
  return AbortSignal.any([context.signal, AbortSignal.timeout(Math.max(1, context.deadline - Date.now()))])
}

export function registerWorkflowLinks(
  service: Pick<ReturnType<typeof createAutomationService>, 'register'>, controller: AutomationController,
  discover: () => Promise<DeviceDiscovery>, current: (key: string) => ITarget | undefined,
) {
  async function select(params: Record<string, unknown>, context: AutomationContext) {
    const { targets } = await waitForRead(context, discover)
    context.checkWorkflowTarget?.(targets)
    const key = params.device as string
    const bound = bindWorkflowTarget(targets, key)
    const device = targets.find(row => row.key === key)
    if (!bound || !device || device.platform !== params.platform || device.ambiguousIdentity) return
    const generation = device.platform === 'android' ? device.androidAttachment : device.connectionGeneration
    if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1) return
    const check = () => {
      checkContext(context)
      bound.check([current(key)])
      context.checkWorkflowTarget?.()
      if (device.platform === 'ios') {
        const id = controller.sessions.forDevice(key)
        if (!id || controller.sessions.get(id).state !== 'running') throw Error('An active iOS mirror is required')
      }
    }
    check()
    return { target: { key, platform: device.platform, connectionGeneration: generation }, check }
  }

  service.register('apps.link-check', async (params, context) => {
    workflowOnly(context)
    const signal = bounded(context)
    try {
      const selected = await select(params, context)
      if (!selected) return { available: false }
      const { target, check } = selected
      const app = params.bundle as string
      const { key, connectionGeneration } = target
      return await waitForRead(context, async () => {
        if (target.platform === 'android') {
          const { checkAndroidWorkflowLink } = await import('../lib/devices/androidLinks')
          const user = await checkAndroidWorkflowLink(key, connectionGeneration, app, signal)
          check()
          if (!user || !/^\d{1,10}$/.test(user)) return { available: false }
          return { available: true, connectionGeneration, androidUserId: user }
        }
        const available = target.platform === 'ios'
          ? await (await import('../lib/devices/iosLinks')).checkIosWorkflowLink(target, app, signal, current)
          : await (await import('../lib/hdc/appLinks')).checkHarmonyWorkflowLink(target, app, params.web === true, signal)
        check()
        return available ? { available: true, connectionGeneration } : { available: false }
      })
    } catch {
      checkContext(context)
      return { available: false }
    }
  })

  service.register('apps.link', async (params, context) => {
    workflowOnly(context)
    const key = params.device as string
    return controller.launchApp(key, context, async (scoped): Promise<LinkResult> => {
      const id = controller.sessions.forDevice(key)
      if (!id || !scoped.checkWorkflowTarget) throw new AutomationFault('UNAUTHORIZED', 'A bound workflow lease is required')
      const { inputSignal } = controller.sessions.requireLease(id, context.clientId)
      const signal = bounded(scoped)
      let sent = false
      try {
        const selected = await select(params, scoped)
        if (!selected || params.connectionGeneration !== selected.target.connectionGeneration)
          return { receipt: 'unsent', state: 'disconnected' }
        const request: LinkRequest = {
          ...selected.target, app: params.bundle as string, url: params.url as string, marker: params.marker as string,
          androidUserId: params.androidUserId as string | undefined,
        }
        if (!validLinkRequest(request)) return { receipt: 'unsent', state: 'unavailable' }
        const guard = () => {
          selected.check()
          signal.throwIfAborted()
          const lease = controller.sessions.requireLease(id, context.clientId)
          if (lease.inputSignal !== inputSignal || lease.state !== 'running') throw Error('Workflow session changed')
        }
        const dispatch = () => {
          guard()
          if (sent) throw Error('Link already dispatched')
          sent = true
        }
        guard()
        let result: LinkResult
        switch (request.platform) {
          case 'android':
            result = await (await import('../lib/devices/androidLinks')).openAndroidLink(request, signal, dispatch)
            break
          case 'harmony':
            result = await (await import('../lib/hdc/appLinks')).openHarmonyLink(request, signal, dispatch)
            break
          case 'ios':
            result = await (await import('../lib/devices/iosLinks')).openIosLink(request, signal, current, dispatch)
            break
        }
        if (result.receipt === 'unknown') controller.sessions.unconfirmedLink(key, inputSignal)
        if (result.state === 'matched') {
          try { guard() } catch { return { receipt: result.receipt, state: 'disconnected' } }
        }
        return result
      } catch {
        const state = signal.aborted ? 'cancelled' : 'unavailable'
        if (sent) controller.sessions.unconfirmedLink(key, inputSignal)
        return { receipt: sent ? 'unknown' : 'unsent', state }
      }
    })
  })
}
