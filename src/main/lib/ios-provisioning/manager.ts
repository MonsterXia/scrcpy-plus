import { randomUUID } from 'node:crypto'
import type { Occupant } from './occupied'
import type { IosSetupState, IosSigningTeam } from 'common/iosProvisioning'
import { setupErrors } from './protocol'
export interface Binding { teamId: string; bundleId: string; revision?: string }
interface ReleaseOffer { token: string; bundleId: string; observed: Occupant }
export interface SetupData { team?: Binding; devices: Record<string, Binding & { installPending?: true }> }
interface Inspection { installed: boolean; expiresAt?: number; ready: boolean; busy: boolean; developerMode: boolean; availability?: 'available' | 'absent' | 'unknown' }
export interface HelperEvent { event: string; phase?: string; challenge?: IosSetupState['challenge'] }
export interface Adapter {
  run(kind: 'sign' | 'device', request: Record<string, unknown>, event: (event: HelperEvent) => void, signal: AbortSignal): Promise<any>
  save(data: SetupData): Promise<void>
  isBusy(udid: string): boolean
  readOccupant(udid: string, bundleId: string, signal: AbortSignal): Promise<Occupant | undefined>
  releaseOccupant(udid: string, bundleId: string, expected: Occupant, signal: AbortSignal): Promise<void>
  artifactVersion?(): Promise<string>
  now(): number
}
const DAY = 86400000
const uncertainAccountErrors = new Set(['cancelled', 'timeout', 'protocol', 'device-error', 'keychain-unavailable'])
export const runnerBundle = (teamId: string) => `io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.${teamId}`
// A caller joining shared work may stop waiting without cancelling its owner.
export function waitForSetup<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
    work.then(value => { signal.removeEventListener('abort', abort); resolve(value) }, error => { signal.removeEventListener('abort', abort); reject(error) })
    if (signal.aborted) abort()
  })
}
export class IosProvisioning {
  private states = new Map<string, IosSetupState>()
  private jobs = new Map<string, { kind: 'prepare' | 'recover'; controller: AbortController; work: Promise<void> }>()
  private occupants = new Map<string, ReleaseOffer>()
  private nextCheck = new Map<string, number>()
  // An installed Runner is not a managed binding until its configuration is durable.
  private uncommitted = new Map<string, Binding & { expiresAt: number }>()
  private account: { authenticated: boolean; teams: IosSigningTeam[] } = { authenticated: false, teams: [] }
  private authJob?: { udid: string; controller: AbortController }
  private logoutJob?: { udid: string; controller: AbortController }
  private selection?: { udid: string; controller: AbortController }
  private accountEpoch = 0
  private disposed = false
  constructor(private adapter: Adapter, private data: SetupData, private change: (udid: string, state: IosSetupState) => void) {}
  private async commit(next: SetupData) {
    await this.adapter.save(next)
    this.data.devices = next.devices
    if (next.team) this.data.team = next.team
    else delete this.data.team
  }
  status(udid: string): IosSetupState { return { ...this.account, ...this.states.get(udid) || { phase: 'idle' } } }
  private set(udid: string, state: IosSetupState) { this.states.set(udid, state); this.change(udid, this.status(udid)) }
  private event(udid: string, signal: AbortSignal) {
    return (event: HelperEvent) => {
      if (signal.aborted) return
      if (event.event === 'challenge') {
        const error = event.challenge?.retry ? (this.status(udid).phase === 'verifying' ? 'invalid-code' : 'delivery-failed') : undefined
        this.set(udid, { phase: 'challenge', challenge: event.challenge, error })
      }
      else if (['installing','mounting','starting'].includes(event.phase || '')) this.set(udid, { phase: event.phase as IosSetupState['phase'] })
    }
  }
  canReply(udid: string) { return this.authJob?.udid === udid && this.status(udid).phase === 'challenge' }
  challengeSubmitted(udid: string, action: 'code' | 'sms' | 'resend' | 'devices') { if (this.canReply(udid)) this.set(udid,{phase:action === 'code' ? 'verifying' : 'sending'}) }
  async restore(signal = new AbortController().signal) {
    const epoch = this.accountEpoch
    const result = await this.adapter.run('sign', { op: 'account' }, () => {}, signal)
    if (epoch !== this.accountEpoch || this.disposed || signal.aborted) return false
    this.account = { authenticated: result.authenticated === true, teams: result.teams || [] }
    return true
  }
  private async reconcileAccount() {
    // Read the durable result while the account mutation slot is still held.
    // The window's cancellation cannot cancel this independent confirmation.
    if (this.disposed || !await this.restore(AbortSignal.timeout(5000))) return false
    if (this.data.team && !this.account.teams.some(team => team.id === this.data.team?.teamId)) {
      await this.commit({ devices: this.data.devices })
    }
    return true
  }
  async login(udid: string, email: string, password: string, caller?: AbortSignal) {
    caller?.throwIfAborted()
    if (this.authJob || this.logoutJob || this.jobs.size || this.selection || this.disposed) throw Error('busy')
    this.accountEpoch++
    const controller = new AbortController(); this.authJob = { udid, controller }
    const signal = caller ? AbortSignal.any([controller.signal, caller]) : controller.signal
    this.set(udid, { phase: 'authenticating' })
    try {
      const result = await this.adapter.run('sign', { op: 'login', email, password }, this.event(udid, signal), signal)
      signal.throwIfAborted()
      this.account = { authenticated: result.authenticated === true, teams: result.teams || [] }
      this.set(udid, { phase: 'team' })
    } catch (e) {
      const code = (e as Error).message
      const uncertain = signal.aborted || uncertainAccountErrors.has(code) || !setupErrors.has(code)
      const reconciled = uncertain && await this.reconcileAccount().catch(() => false)
      const phase = reconciled && this.account.authenticated ? 'team' : signal.aborted ? 'cancelled' : 'login'
      this.set(udid, { phase, ...(signal.aborted ? {} : { error: setupErrors.has(code) ? code : 'device-error' }) })
      throw e
    }
    finally { this.authJob = undefined }
  }
  async selectTeam(udid: string, teamId: string, caller?: AbortSignal) {
    caller?.throwIfAborted()
    if (this.jobs.size || this.authJob || this.logoutJob || this.selection || this.disposed || !this.account.authenticated || !this.account.teams.some(t => t.id === teamId) || !/^[A-Z0-9]{10}$/.test(teamId)) throw Error('team-unavailable')
    const controller = new AbortController(); this.selection = {udid,controller}
    const signal = caller ? AbortSignal.any([controller.signal, caller]) : controller.signal
    try {
      await this.commit({ ...this.data, team: { teamId, bundleId: runnerBundle(teamId) } })
      signal.throwIfAborted()
    } catch (e) { if (signal.aborted) this.set(udid, { phase: 'cancelled' }); throw e }
    finally { this.selection = undefined }
    return this.prepare(udid, true, signal)
  }
  prepare(udid: string, interactive = true, caller?: AbortSignal, releaseToken?: string): Promise<void> {
    if (caller?.aborted) return Promise.reject(caller.reason)
    const pending = this.jobs.get(udid)
    if (pending) {
      const done = waitForSetup(pending.work, caller)
      return pending.kind === 'recover' || releaseToken
        ? done.then(() => this.prepare(udid, interactive, caller, releaseToken)) : done
    }
    if (this.disposed || !/^[a-fA-F0-9-]{8,64}$/.test(udid)) return Promise.reject(Error('device-unavailable'))
    if (this.authJob || this.logoutJob || this.jobs.size || this.selection) return Promise.reject(Error('busy'))
    const wasStalled = this.status(udid).phase === 'stalled'
    const previous = this.occupants.get(udid)
    const consent = releaseToken ? previous : undefined
    if (releaseToken && (this.status(udid).releaseToken !== releaseToken || consent?.token !== releaseToken)) {
      this.set(udid, { phase: 'error', error: 'session-changed' })
      return Promise.reject(Error('session-changed'))
    }
    const binding = interactive && !releaseToken ? this.data.team || this.data.devices[udid] : this.data.devices[udid]
    if (!binding) { this.set(udid, { phase: this.account.authenticated ? 'team' : 'login' }); return Promise.reject(Error('auth-required')) }
    if (!interactive && this.data.devices[udid]?.installPending) {
      this.set(udid, { phase: 'error', error: 'binding-unconfirmed' })
      return Promise.reject(Error('binding-unconfirmed'))
    }
    this.occupants.delete(udid)
    if (consent && consent.bundleId !== binding.bundleId) return Promise.reject(Error('session-changed'))
    if (this.adapter.isBusy(udid)) { this.set(udid, { phase: 'deferred' }); return Promise.resolve() }
    const controller = new AbortController(), signal = caller ? AbortSignal.any([controller.signal, caller]) : controller.signal
    const onEvent = this.event(udid, signal)
    const run = async (kind: 'sign' | 'device', payload: Record<string, unknown>, event = onEvent) => {
      signal.throwIfAborted()
      const result = await this.adapter.run(kind, payload, event, signal)
      signal.throwIfAborted(); return result
    }
    let restartRequested = false
    const work = (async () => {
      this.set(udid, { phase: 'checking' })
      const request = { udid, bundleId: binding.bundleId }
      let restarted = false
      if (consent) {
        let restart = wasStalled
        if (!restart) {
          try { await this.adapter.releaseOccupant(udid, binding.bundleId, consent.observed, signal) }
          catch (error) {
            if ((error as Error).message !== 'release-failed') throw error
            restart = true
          }
        }
        if (restart) {
          restartRequested = true
          this.set(udid, { phase: 'starting' })
          const result = await run('device', { op: 'restart', ...request, ...consent.observed })
          restarted = result.restarted === true
        }
        signal.throwIfAborted()
      }
      let info: Inspection = await run('device', { op: 'inspect', ...request })
      if (this.adapter.isBusy(udid)) { this.set(udid, { phase: 'deferred', expiresAt: info.expiresAt }); return }
      if (info.busy) {
        const managed = info.ready && this.data.devices[udid]?.bundleId === binding.bundleId
        await this.describeOccupant(udid, managed ? binding.bundleId : undefined, signal, info.expiresAt, consent ? undefined : previous, wasStalled)
        return
      }
      if (info.availability === 'unknown') throw Error('status-unknown')
      const revision = await this.adapter.artifactVersion?.(); signal.throwIfAborted()
      const previousBinding = this.data.devices[udid]
      const pendingSave = this.uncommitted.get(udid)
      const confirmed = pendingSave && pendingSave.bundleId === binding.bundleId && pendingSave.revision === revision &&
        info.installed && info.expiresAt === pendingSave.expiresAt && info.expiresAt > this.adapter.now()
      const due = previousBinding?.bundleId !== binding.bundleId || previousBinding.revision !== revision ||
        !info.installed || !info.expiresAt || info.expiresAt <= this.adapter.now() + DAY
      if (due && !confirmed) {
        // An old binding survives a failed final write. Fence its automatic
        // renewal across restarts before we can change anything on the phone.
        // A first install has no persisted binding eligible for automatic work.
        if (previousBinding && !previousBinding.installPending) {
          await this.commit({ ...this.data, devices: {
            ...this.data.devices, [udid]: { ...previousBinding, installPending: true },
          } })
        }
        let installAuthorized = false
        try {
          signal.throwIfAborted()
          this.set(udid, { phase: 'signing' })
          await run('sign', { op: 'install', udid, teamId: binding.teamId }, event => {
            if (event.event === 'install-authorized') installAuthorized = true
            else onEvent(event)
          })
        }
        catch (error) {
          if (previousBinding && !previousBinding.installPending && !installAuthorized) {
            await this.commit({ ...this.data, devices: { ...this.data.devices, [udid]: previousBinding } })
          }
          throw error
        }
        info = await run('device', { op: 'inspect', ...request })
        if (!info.installed || !info.expiresAt || info.expiresAt <= this.adapter.now()) throw Error('profile-invalid')
        this.uncommitted.set(udid, { ...binding, revision, expiresAt: info.expiresAt })
      }
      const saved = { teamId: binding.teamId, bundleId: binding.bundleId, revision }
      await this.commit({ ...this.data, devices: { ...this.data.devices, [udid]: saved } })
      this.uncommitted.delete(udid)
      signal.throwIfAborted()
      if (!info.ready) {
        if (!info.developerMode) throw Error('developer-mode')
        this.set(udid, { phase: 'starting', expiresAt: info.expiresAt })
        const started = await run('device', { op: 'start', ...request })
        if (!started.ready) throw Error('start-timeout')
      }
      this.set(udid, { phase: 'ready', expiresAt: info.expiresAt, ...(restarted && { resumeWithScreenshots: true }) })
    })().catch(error => {
      const code = setupErrors.has(error.message) ? error.message : this.uncommitted.has(udid) ? 'binding-unconfirmed' : 'device-error'
      this.set(udid, signal.aborted ? { phase: 'cancelled' } : {
        phase: code === 'auth-required' ? 'login' : 'error', error: code,
        ...(restartRequested && code === 'start-timeout' && { resumeWithScreenshots: true }),
      })
      throw error
    }).finally(() => { this.jobs.delete(udid); this.nextCheck.set(udid, this.adapter.now() + 15 * 60000) })
    this.jobs.set(udid, { kind: 'prepare', controller, work }); return work
  }
  private async describeOccupant(udid: string, bundleId: string | undefined, signal: AbortSignal, expiresAt?: number, previous?: ReleaseOffer, wasStalled = false) {
    let token: string | undefined
    if (bundleId) {
      const observed = await this.adapter.readOccupant(udid, bundleId, signal)
      signal.throwIfAborted()
      if (observed) {
        const unchanged = previous?.bundleId === bundleId && previous.observed.runnerId === observed.runnerId &&
          previous.observed.sessionId === observed.sessionId
        token = unchanged ? previous.token : randomUUID()
        this.occupants.set(udid, { token, bundleId, observed })
      }
    }
    const stalled = wasStalled && token && token === previous?.token
    this.set(udid, { phase: stalled ? 'stalled' : 'occupied', releaseToken: token, expiresAt })
  }
  async offerStalledSession(udid: string, expected: Occupant, signal: AbortSignal) {
    const binding = this.data.devices[udid]
    if (!binding || this.preparing(udid)) return false
    const observed = await this.adapter.readOccupant(udid, binding.bundleId, signal).catch(() => undefined)
    signal.throwIfAborted()
    if (!observed || observed.runnerId !== expected.runnerId || observed.sessionId !== expected.sessionId) return false
    const token = randomUUID()
    this.occupants.set(udid, { token, bundleId: binding.bundleId, observed })
    this.set(udid, { phase: 'stalled', releaseToken: token })
    return true
  }
  // Another client can acquire the Runner between preparation and session creation.
  async inspectContendedRunner(udid: string, signal: AbortSignal) {
    signal.throwIfAborted()
    try {
      await this.describeOccupant(udid, this.data.devices[udid]?.bundleId, signal, this.status(udid).expiresAt)
    } catch (error) {
      signal.throwIfAborted()
      this.set(udid, { phase: 'error', error: (error as Error).message === 'runner-mismatch' ? 'runner-mismatch' : 'release-unavailable' })
    }
  }
  async recoverRunner(udid: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const binding = this.data.devices[udid]
    if (!binding) throw Error('not-installed')
    if (this.disposed || this.jobs.size || this.authJob || this.logoutJob || this.selection) throw Error('busy')
    const controller = new AbortController()
    const recoverySignal = AbortSignal.any([signal, controller.signal])
    const work = this.adapter.run('device', { op: 'recover', udid, bundleId: binding.bundleId },
      () => {}, recoverySignal).then(result => {
      recoverySignal.throwIfAborted()
      if (result.busy) throw Error('busy')
      if (!result.ready || result.runnerBundleId !== binding.bundleId) throw Error('runner-mismatch')
    }).finally(() => { this.jobs.delete(udid) })
    this.jobs.set(udid, { kind: 'recover', controller, work })
    return work
  }
  async renew(online: string[]) {
    for (const udid of Object.keys(this.data.devices)) {
      if (this.disposed || this.authJob || this.logoutJob || this.jobs.size) return
      if (!online.includes(udid) || this.data.devices[udid].installPending || this.adapter.isBusy(udid) || (this.nextCheck.get(udid) || 0) > this.adapter.now()) continue
      await this.prepare(udid, false).catch(() => {})
    }
  }
  preparing(udid: string) { return this.jobs.has(udid) || this.selection?.udid === udid }
  managed(udid: string) { return !!this.data.devices[udid] }
  cancel(udid: string) {
    this.jobs.get(udid)?.controller.abort()
    if (this.selection?.udid === udid) this.selection.controller.abort()
    if (this.authJob?.udid === udid) this.authJob.controller.abort()
    if (this.logoutJob?.udid === udid) this.logoutJob.controller.abort()
    this.set(udid, { phase: 'cancelled' })
  }
  reauthorize(udid: string) {
    if (this.jobs.size || this.authJob || this.logoutJob || this.selection || this.disposed) throw Error('busy')
    this.set(udid,{phase:'login'})
  }
  async logout(udid: string, caller?: AbortSignal) {
    caller?.throwIfAborted()
    if (this.jobs.size || this.authJob || this.logoutJob || this.selection || this.disposed) throw Error('busy')
    this.accountEpoch++
    const controller = new AbortController(); this.logoutJob = { udid, controller }
    const signal = caller ? AbortSignal.any([controller.signal, caller]) : controller.signal
    try {
      await this.adapter.run('sign', { op: 'logout' }, () => {}, signal)
      signal.throwIfAborted()
      this.account = { authenticated: false, teams: [] }
      await this.commit({ devices: this.data.devices }); signal.throwIfAborted()
      this.set(udid, { phase: 'login' })
    } catch (e) {
      await this.reconcileAccount().catch(() => {})
      if (!this.account.authenticated) this.set(udid, { phase: 'login' })
      else if (signal.aborted) this.set(udid, { phase: 'cancelled' })
      throw e
    }
    finally { this.logoutJob = undefined }
  }
  dispose() { this.disposed = true; for (const udid of this.jobs.keys()) this.cancel(udid); if (this.authJob) this.cancel(this.authJob.udid); if (this.logoutJob) this.cancel(this.logoutJob.udid); if (this.selection) this.cancel(this.selection.udid) }
}
