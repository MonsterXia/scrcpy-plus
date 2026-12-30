import { clientRole, type ClientIdentity } from '../../automation/clientIdentity'
import { workflowEmulatorSerial } from '../../common/automation/workflowEmulator'
import { bindWorkflowTarget } from '../../common/automation/workflowRetry'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { ITarget } from '../../common/types'
import { AutomationFault, checkContext } from '../../common/automation/protocol'
import type { AutomationContext } from '../../common/automation/protocol'

export type SessionState = 'starting' | 'authorizing' | 'waiting' | 'running' | 'disconnected' | 'error' | 'stopping' | 'stopped'
export interface SessionInfo { sessionId: string; deviceKey: string; platform: string; name: string; state: SessionState; revision: number }
export interface SessionControls {
  close(): Promise<void>
  hide(): void
  show(): void
  cleanupState?(state: 'stopping' | 'error'): void
}
interface Lease extends Required<ClientIdentity> {
  exclusive?: boolean
  leaseId: string
  input: AbortController
  target?: ReturnType<typeof bindWorkflowTarget>
}
// Cleanup outlives both a caller's deadline and a rejected backend close.
// Its lease IDs identify who can retry release, never who can use the mirror.
interface Cleanup { pending?: Promise<void>; waiter?: Promise<void> }
interface Entry {
  info: SessionInfo
  controls: SessionControls
  gui: boolean
  leases: Map<string, Lease>
  released: Map<string, { clientId: string; at: number }>
  stoppedAt?: number
  cleanup?: Cleanup
}
export class AutomationSessions {
  private entries = new Map<string, Entry>()
  private devices = new Map<string, string>()
  private opening = new Map<string, Promise<void>>()
  private claimants = new Map<string, number>()
  constructor(readonly instanceId: string, private now = Date.now, private cleanupTimeoutMs?: number) {}
  private prune() {
    for (const [id, entry] of this.entries) {
      if (entry.stoppedAt !== undefined && this.now() - entry.stoppedAt >= 300000) this.entries.delete(id)
      else for (const [leaseId, released] of entry.released) if (this.now() - released.at >= 300000) entry.released.delete(leaseId)
    }
  }
  private entry(id: string) {
    this.prune()
    const entry = this.entries.get(id)
    if (!entry) throw new AutomationFault('NOT_FOUND', 'Session is unknown or belongs to an earlier instance')
    return entry
  }
  get(id: string): SessionInfo { return { ...this.entry(id).info } }
  list(): SessionInfo[] { this.prune(); return [...this.entries.values()].map(entry => ({ ...entry.info })) }
  workspaceList() { return this.list().filter(row => !workflowEmulatorSerial(row.deviceKey)) }
  forDevice(key: string): string | undefined { return this.devices.get(key) }
  hasGui(id: string) { return this.entry(id).gui }
  inUse(id: string) {
    const entry = this.entries.get(id)
    // Registration may precede the first lease while open() is still pending.
    return !!entry && !entry.cleanup && entry.stoppedAt === undefined &&
      (entry.gui || entry.leases.size > 0 || this.claimants.has(entry.info.deviceKey))
  }
  private workflow(device: string) {
    const id = this.devices.get(device)
    if (!id) return
    const entry = this.entry(id)
    if (!entry.cleanup) return [...entry.leases.values()].find(lease => lease.clientRole === 'workflow')
  }
  workflowTarget(device: string) { return this.workflow(device)?.target }
  unconfirmedLink(device: string, input: AbortSignal) {
    // Stop queued actions on this lease. A late result must not interrupt
    // a new owner, even if it has the same client ID and device key.
    const owner = this.workflow(device)
    if (owner?.input.signal === input)
      owner.input.abort(new AutomationFault('OUTCOME_UNKNOWN', 'Link dispatch was not confirmed', 'unknown'))
  }
  assertInputOwner(device: string, client: ClientIdentity) {
    const owner = this.workflow(device)
    if (owner && owner.clientId !== client.clientId)
      throw new AutomationFault('BUSY', 'A workflow is using this device')
    if (clientRole(client) === 'workflow' && (!owner || owner.input.signal.aborted))
      throw new AutomationFault('CANCELLED', 'Workflow interrupted')
    return owner?.input.signal
  }
  manualInput(device: string) {
    // Retain the lease for cleanup while cancelling pending and future inputs.
    this.workflow(device)?.input.abort(new AutomationFault('CANCELLED', 'Manual input interrupted workflow'))
  }
  canRecord(device: string) {
    const id = this.devices.get(device)
    const entry = id && this.entries.get(id)
    return !workflowEmulatorSerial(device) && !!entry && entry.gui && !this.workflow(device) && !['error','disconnected','stopping','stopped'].includes(entry.info.state)
  }
  register(target: ITarget, controls: SessionControls, gui = true) {
    const existing = this.devices.get(target.key)
    if (existing) throw new AutomationFault('BUSY', 'A session already owns this device')
    const sessionId = `${this.instanceId}:${randomUUID()}`
    this.entries.set(sessionId, { info: { sessionId, deviceKey: target.key, platform: target.platform, name: target.name, state: 'starting', revision: 1 }, controls, gui, leases: new Map(), released: new Map() })
    this.devices.set(target.key, sessionId)
    return sessionId
  }
  setState(id: string, state: SessionState) {
    const entry = this.entries.get(id)
    if (!entry || entry.info.state === 'stopped') return
    if (state === 'stopped') return this.closed(id)
    if (state === 'stopping') this.beginCleanup(entry)
    else if (entry.cleanup && state !== 'error') return
    if (entry.info.state === state) return
    entry.info.state = state
    entry.info.revision++
    // A caller can time out while the underlying close is still pending.
    // Keep the window and device list in sync with the same bounded wait.
    if (entry.cleanup && (state === 'stopping' || state === 'error')) {
      try { entry.controls.cleanupState?.(state) }
      catch { console.warn('Mirror cleanup status unavailable') }
    }
  }
  closed(id: string) {
    const entry = this.entries.get(id)
    if (!entry || entry.info.state === 'stopped') return
    entry.info.state = 'stopped'; entry.info.revision++; entry.stoppedAt = this.now(); entry.gui = false
    for (const lease of entry.leases.values()) this.retire(entry, lease)
    if (this.devices.get(entry.info.deviceKey) === id) this.devices.delete(entry.info.deviceKey)
  }
  claimGui(id: string, show = true) {
    const entry = this.entry(id)
    if (!this.inUse(id)) throw new AutomationFault('UNAVAILABLE', 'Session is stopping or stopped')
    entry.gui = true; if (show) entry.controls.show()
  }
  releaseGui(id: string) {
    const entry = this.entry(id); entry.gui = false
    for (const lease of entry.leases.values()) if (lease.exclusive) this.revokeInput(lease)
    if (this.hasLeases(id)) { entry.controls.hide(); return true }
    this.beginCleanup(entry)
    return false
  }
  hasLeases(id?: string) {
    const entries = id ? [this.entry(id)] : [...this.entries.values()]
    return entries.some(entry => !entry.cleanup && entry.leases.size > 0)
  }
  leases(clientId: string) {
    this.prune()
    return [...this.entries.values()].flatMap(entry => {
      const lease = entry.leases.get(clientId)
      return lease ? [{ sessionId: entry.info.sessionId, deviceKey: entry.info.deviceKey, leaseId: lease.leaseId }] : []
    })
  }
  requireLease(id: string, clientId: string) {
    const entry = this.entry(id)
    const lease = entry.leases.get(clientId)
    if (!lease) throw new AutomationFault('UNAUTHORIZED', 'Client does not hold this session')
    if (!this.inUse(id)) throw new AutomationFault('UNAVAILABLE', 'Session is not active')
    lease.input.signal.throwIfAborted()
    return { ...entry.info, inputSignal: lease.input.signal }
  }
  // A tap group only borrows an existing visible session. Claim synchronously
  // so another client cannot join between checking occupancy and taking input.
  claimTap(id: string, client: ClientIdentity) {
    const entry = this.entry(id)
    const { clientId } = client
    const role = clientRole(client)
    if (role !== 'workflow' || !entry.gui || entry.info.state !== 'running' ||
        entry.cleanup || this.hasLeases(id) || this.claimants.has(entry.info.deviceKey)) return
    const lease: Lease = { clientId, clientRole: role, leaseId: randomUUID(), exclusive: true, input: new AbortController() }
    entry.leases.set(clientId, lease)
    return { leaseId: lease.leaseId, signal: lease.input.signal }
  }
  async start(target: ITarget, context: AutomationContext, open: () => Promise<unknown>) {
    this.claimants.set(target.key, (this.claimants.get(target.key) || 0) + 1)
    try { return await this.acquire(target, context, open) }
    finally {
      const remaining = this.claimants.get(target.key)! - 1
      if (remaining) this.claimants.set(target.key, remaining)
      else {
        this.claimants.delete(target.key)
        const id = this.devices.get(target.key)
        const entry = id && this.entries.get(id)
        if (entry && !entry.cleanup && !entry.gui && !entry.leases.size) await this.closeEntry(entry).catch(() => {})
      }
    }
  }
  private async acquire(target: ITarget, context: AutomationContext, open: () => Promise<unknown>) {
    checkContext(context)
    const created = !this.devices.has(target.key) && !this.opening.has(target.key)
    if (!this.devices.has(target.key)) {
      let pending = this.opening.get(target.key)
      if (!pending) {
        pending = Promise.resolve().then(open).then(() => {})
        this.opening.set(target.key, pending)
        void pending.finally(() => { if (this.opening.get(target.key) === pending) this.opening.delete(target.key) }).catch(() => {})
      }
      await pending
    }
    const id = this.devices.get(target.key)
    if (!id) throw new AutomationFault('UNAVAILABLE', 'Backend did not register a session')
    const entry = this.entry(id)
    checkContext(context)
    if (!this.inUse(id)) throw new AutomationFault('BUSY', 'Session cleanup is in progress')
    if (this.workflow(target.key)?.exclusive) throw new AutomationFault('BUSY', 'Tap group active')
    const role = clientRole(context)
    if (role === 'workflow') {
      const owner = this.workflow(target.key)
      if (owner && owner.clientId !== context.clientId) throw new AutomationFault('BUSY', 'Device already running a workflow')
    }
    let lease = entry.leases.get(context.clientId)
    lease?.input.signal.throwIfAborted()
    if (!lease) {
      lease = { leaseId: randomUUID(), clientId: context.clientId, clientRole: role, input: new AbortController() }
      if (lease.clientRole === 'workflow') lease.target = bindWorkflowTarget([target], target.key)
      entry.leases.set(context.clientId, lease)
    }
    return { ...entry.info, leaseId: lease.leaseId, created }
  }
  terminate(id: string) { return this.closeEntry(this.entry(id)) }
  private beginCleanup(entry: Entry) {
    if (!entry.cleanup) {
      entry.cleanup = {}
      entry.gui = false
      for (const lease of entry.leases.values()) this.revokeInput(lease)
    }
    return entry.cleanup
  }
  private closeEntry(entry: Entry) {
    if (entry.stoppedAt !== undefined) return Promise.resolve()
    const cleanup = this.beginCleanup(entry)
    if (cleanup.waiter) return cleanup.waiter
    this.setState(entry.info.sessionId, 'stopping')
    // Retain an in-flight close after the caller's bounded wait expires. A
    // second release joins it; it must not overlap a second backend teardown.
    if (!cleanup.pending) {
      cleanup.pending = Promise.resolve().then(() => entry.controls.close())
        .then(() => this.closed(entry.info.sessionId))
        .finally(() => { cleanup.pending = undefined })
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    cleanup.waiter = Promise.race([cleanup.pending, new Promise<never>((_resolve,reject) => {
      // A lost JPEG stop can need two 3s RPCs and a guarded HDC reconnect.
      const limit = this.cleanupTimeoutMs ?? (entry.info.platform === 'harmony' ? 15000 : 5000)
      timer = setTimeout(() => reject(new Error('Cleanup deadline exceeded')), limit)
    })]).catch(() => {
      this.setState(entry.info.sessionId, 'error')
      throw new AutomationFault('OUTCOME_UNKNOWN', 'Session cleanup could not be confirmed', 'unknown')
    }).finally(() => { clearTimeout(timer); cleanup.waiter = undefined })
    return cleanup.waiter
  }
  private revokeInput(lease: Lease) {
    lease.input.abort(new AutomationFault('UNAUTHORIZED', 'Input lease was released'))
  }
  private retire(entry: Entry, lease: Lease) {
    entry.leases.delete(lease.clientId)
    entry.released.set(lease.leaseId, { clientId: lease.clientId, at: this.now() })
    this.revokeInput(lease)
  }
  async release(id: string, leaseId: string, context: AutomationContext) {
    checkContext(context)
    const entry = this.entry(id)
    if (entry.released.get(leaseId)?.clientId === context.clientId) return this.get(id)
    const lease = entry.leases.get(context.clientId)
    if (!lease || lease.leaseId !== leaseId) throw new AutomationFault('UNAUTHORIZED', 'Lease does not belong to this client')
    if (!entry.cleanup && (entry.gui || entry.leases.size > 1)) this.retire(entry, lease)
    else await this.closeEntry(entry)
    return this.get(id)
  }
  async releaseLease(leaseId: string, context: AutomationContext) {
    this.prune()
    for (const entry of this.entries.values()) {
      if (entry.leases.get(context.clientId)?.leaseId === leaseId || entry.released.get(leaseId)?.clientId === context.clientId)
        return this.release(entry.info.sessionId, leaseId, context)
    }
    throw new AutomationFault('NOT_FOUND', 'Lease not found for this client')
  }
  async wait(id: string, state: SessionState, context: AutomationContext) {
    while (true) {
      checkContext(context)
      const info = this.get(id)
      if (info.state === state) return info
      if (['error','disconnected','stopped'].includes(info.state)) throw new AutomationFault('UNAVAILABLE', `Session entered ${info.state}`)
      try { await delay(Math.max(1, Math.min(25, context.deadline - Date.now())), undefined, { signal: context.signal }) }
      catch { checkContext(context); throw new AutomationFault('CANCELLED', 'Session wait cancelled') }
    }
  }
}
