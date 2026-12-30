// SPDX-License-Identifier: MIT
import type { PhonePlatform } from '../common/automation/phone'
import { bindWorkflowTarget } from '../common/automation/workflowRetry'
import { isWorkflowEmulator, workflowEmulatorSerial } from '../common/automation/workflowEmulator'
import { createPhoneIdentity, type PhoneRole } from './clientIdentity'
import { AutomationFault, checkContext, invalid, isRecord } from '../common/automation/protocol'
import type { AutomationContext } from '../common/automation/protocol'

export type PhoneRequest = (
  operation: string,
  params: Record<string, unknown>,
  context: AutomationContext,
) => Promise<unknown>
export interface PhoneLease {
  device: string
  platform: PhonePlatform
  session: string
  lease: string
  checkAttachment?: (inventory: unknown) => void
}
export interface WorkflowTarget {
  platform: PhonePlatform
  binding: NonNullable<ReturnType<typeof bindWorkflowTarget>>
  link?: { connectionGeneration: number; androidUserId?: string }
}
export function childContext(c: AutomationContext, duration: number) {
  return { ...c, deadline: Math.min(c.deadline, Date.now() + duration) }
}
export function malformed(): never {
  throw new AutomationFault('INTERNAL', 'Invalid local automation response')
}

export class PhoneSession {
  // Never share the full-mode persisted client or another stdio connection's lease.
  readonly identity: ReturnType<typeof createPhoneIdentity>
  private selected?: string
  private current?: PhoneLease
  private attachment?: WorkflowTarget['binding']
  private pendingRelease?: Promise<void>
  constructor(readonly call: PhoneRequest, private platforms: readonly PhonePlatform[], role: PhoneRole) {
    this.identity = createPhoneIdentity(role)
  }

  private async discover(c: AutomationContext) {
    const result = await this.call('devices.list', {}, c)
    if (!isRecord(result) || !Array.isArray(result.devices)) malformed()
    const devices = result.devices.flatMap((item) => {
      if (!isRecord(item) || typeof item.key !== 'string' || !item.key) malformed()
      const platform = item.platform as PhonePlatform
      if (!this.platforms.includes(platform) || (platform === 'ios' && item.transport !== 'usb')) return []
      if ((item.transport === 'emulator' || workflowEmulatorSerial(item.key)) &&
          (this.identity.clientRole !== 'workflow' || !isWorkflowEmulator(item))) return []
      return [
        {
          device: item.key,
          name: String(item.name || item.model || item.key),
          platform,
          state: String(item.state || 'offline'),
        },
      ]
    })
    const errors = Array.isArray(result.errors)
      ? result.errors
          .filter((e) => isRecord(e) && this.platforms.includes(e.platform as PhonePlatform))
          .map((e) => e.platform)
      : []
    return {
      inventory: result.devices,
      workflowEmulators: result.workflowEmulators,
      list: { devices, ...(errors.length ? { discoveryFailed: errors } : {}) },
    }
  }

  async list(c: AutomationContext, workflowPreview = false) {
    const { list, workflowEmulators } = await this.discover(c)
    // Preview only in multi-device mode. Never add these keys to the
    // interactive list from which a single connected phone can be inferred.
    if (!workflowPreview || !this.platforms.includes('android') || !Array.isArray(workflowEmulators)) return list
    const rows = workflowEmulators.filter(isWorkflowEmulator).map(item => ({
      device: item.key,
      serial: item.connectionId,
      source: 'emulator',
      name: String(item.name || item.model || item.connectionId),
      platform: item.platform,
      state: item.state,
    }))
    return rows.length ? { ...list, workflowEmulators: rows } : list
  }

  async workflowTarget(device: string, c: AutomationContext): Promise<WorkflowTarget> {
    const { inventory, list } = await this.discover(c)
    checkContext(c)
    const matches = list.devices.filter(item => item.device === device)
    if (matches.length !== 1) throw new AutomationFault('NOT_FOUND', 'Workflow target unavailable')
    const target = matches[0]
    if (target.state === 'unauthorized') throw new AutomationFault('UNAUTHORIZED', 'Authorize the selected phone')
    if (target.state !== 'ready') throw new AutomationFault('UNAVAILABLE', 'Workflow target not ready')
    const binding = bindWorkflowTarget(inventory, device)
    if (!binding) throw new AutomationFault('NOT_FOUND', 'Cannot identify the workflow target')
    return { platform: target.platform, binding }
  }

  async ensure(device: string | undefined, c: AutomationContext, pinned = false, expected?: WorkflowTarget) {
    if (this.pendingRelease) await this.pendingRelease
    const selected = device ?? this.selected
    if (this.current && selected === this.current.device) {
      const info = await this.call('sessions.get', { session: this.current.session }, c).catch((error) => {
        if (error instanceof AutomationFault && error.code === 'NOT_FOUND') return undefined
        throw error
      })
      if (isRecord(info) && info.state === 'running') {
        // phone_parallel can borrow a lease created by an earlier phone_observe.
        // A running session alone cannot prove it belongs to the new discovery.
        if (expected) {
          try {
            if (this.current.platform !== expected.platform ||
                this.attachment?.connection !== expected.binding.connection ||
                this.attachment.status !== expected.binding.status)
              throw new AutomationFault('NOT_FOUND', 'Workflow target changed')
            // A step delay or session lookup can outlive the original attachment.
            expected.binding.check((await this.discover(c)).inventory)
          } catch (error) {
            if (this.identity.clientRole === 'interactive') await this.release()
            throw error
          }
        }
        return this.current
      }
      // Pinned workflows release in finally so a failed diagnostic read
      // cannot swallow a separate failure to release the original lease.
      if (!pinned || this.identity.clientRole !== 'workflow') await this.release()
    }
    if (pinned)
      throw new AutomationFault(
        'UNAVAILABLE',
        'The original mirror session ended. Check the phone before restarting.',
      )
    const { inventory, list: { devices, discoveryFailed } } = await this.discover(c)
    if (expected) {
      const matches = devices.filter(item => item.device === selected)
      if (matches.length !== 1 || matches[0].platform !== expected.platform)
        throw new AutomationFault('UNAVAILABLE', 'Workflow target platform changed')
      if (matches[0].state === 'unauthorized') throw new AutomationFault('UNAUTHORIZED', 'Authorize the selected phone')
      expected.binding.check(inventory)
    }
    if (!devices.length)
      throw new AutomationFault(
        'UNAVAILABLE',
        'No phone available. Open Scrcpy Plus, connect and authorize a phone.',
      )
    if (!selected && (devices.length > 1 || discoveryFailed || workflowEmulatorSerial(devices[0].device)))
      invalid('Call phone_list and pass an explicit device key to phone_observe')
    const target = selected ? devices.find((item) => item.device === selected) : devices[0]
    if (!target)
      throw new AutomationFault(
        'NOT_FOUND',
        'Selected phone not available. Call phone_list and choose a device.',
      )
    if (target.state !== 'ready')
      throw new AutomationFault('UNAVAILABLE', 'Unlock the selected phone and authorize it in Scrcpy Plus')
    const attachment = bindWorkflowTarget(inventory, target.device)
    await this.release()
    checkContext(c)
    this.selected = target.device
    const result = await this.call('sessions.start', { device: target.device,
      ...(expected?.link && target.platform === 'ios' && { existingOnly: true }) }, c)
    if (!isRecord(result) || typeof result.sessionId !== 'string' || typeof result.leaseId !== 'string')
      malformed()
    const lease = {
      device: target.device,
      platform: target.platform,
      session: result.sessionId,
      lease: result.leaseId,
      // A later observation can verify the selection made before start
      // without exposing the original device inventory or connection ID.
      checkAttachment: attachment?.check,
    }
    this.current = lease
    this.attachment = attachment
    try {
      if (result.deviceKey !== target.device || result.platform !== target.platform) malformed()
      await this.call('sessions.wait', { session: lease.session, state: 'running' }, c)
      // Session creation performs its own discovery. Recheck the original selection
      // before the CLI or MCP can send its first action to the newly opened session.
      if (expected) expected.binding.check((await this.discover(c)).inventory)
      return lease
    } catch (error) {
      // The workflow runner records lease cleanup separately from the
      // original failure, including a failed identity check after start.
      if (this.identity.clientRole !== 'workflow') await this.release()
      throw error
    }
  }

  async release() {
    if (this.pendingRelease) return this.pendingRelease
    const previous = this.current
    if (!previous) return
    this.current = undefined
    this.attachment = undefined
    const context = {
      ...this.identity,
      signal: new AbortController().signal,
      deadline: Date.now() + 17000,
    }
    this.pendingRelease = this.call('sessions.release', { lease: previous.lease }, context)
      .then(() => {})
      .catch((error) => {
        if (error instanceof AutomationFault && error.code === 'NOT_FOUND') return
        throw error
      })
      .finally(() => {
        this.pendingRelease = undefined
      })
    return this.pendingRelease
  }
}

export async function resolveApp(call: PhoneRequest, lease: PhoneLease, name: string, c: AutomationContext, exact = false) {
  const device = lease.device
  const query = name.trim()
  // Pin the active Android user from the first inventory read through the
  // actual launch. A user switch must not open the same package in another profile.
  const android = lease.platform === 'android'
  const inventory = await call('apps.list', android ? { device, withAndroidUser: true } : { device }, c)
  const apps: { device: string; androidUserId?: number } = { device }
  let bundles = inventory
  if (android) {
    if (
      !isRecord(inventory) ||
      typeof inventory.androidUserId !== 'number' ||
      !Number.isInteger(inventory.androidUserId) ||
      inventory.androidUserId < 0 ||
      inventory.androidUserId > 2147483647
    )
      malformed()
    apps.androidUserId = inventory.androidUserId
    bundles = inventory.bundles
  }
  if (!Array.isArray(bundles)) malformed()
  let bundle = query
  if (!bundles.includes(query)) {
    if (exact) throw new AutomationFault('NOT_FOUND', 'Mapped app is not installed')
    const matches = await call('apps.list', { ...apps, matchLabel: query }, c)
    if (!Array.isArray(matches)) malformed()
    if (!matches.length)
      throw new AutomationFault('NOT_FOUND', 'No exact local app name found. Use its bundle identifier.')
    if (matches.length !== 1) invalid('Several apps match. Use an exact bundle identifier.')
    bundle = matches[0]
    if (typeof bundle !== 'string' || !bundles.includes(bundle)) malformed()
  }
  if (lease.platform === 'ios') return { device, bundle }
  const info = await call('apps.info', { ...apps, bundle }, c)
  if (
    !isRecord(info) ||
    info.bundleName !== bundle ||
    typeof info.mainAbility !== 'string' ||
    !info.mainAbility
  )
    throw new AutomationFault('UNAVAILABLE', 'No launchable activity or ability found for this app')
  return { ...apps, bundle, ability: info.mainAbility }
}
