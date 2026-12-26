import { getUserDataPath, resolveResources } from 'share/main/lib/util'
import { CaptureUiDriver } from './captureDriver'
import { existingControlOnly } from './captureSessions'
import { ControlRecovery } from './controlRecovery'
import { runFiniteShell } from './finiteShell'
import { NativeVideo } from './nativeVideo'
import type { DeviceClient } from './serverPort'

type Endpoint = DeviceClient['options']
type Valid = () => boolean
type ScopedShell = (command: string, onDispatch?: () => void) => Promise<string>
const always = () => true

type ControlForward = { local: string; remote: string }
type BootstrapWrite = { endpoint: Endpoint; confirmed: Promise<boolean>; forward?: ControlForward }
type Target = Awaited<ReturnType<DeviceClient['getTarget']>>

class BootstrapWrites {
  private readonly byTarget = new Map<string, Set<BootstrapWrite>>()

  async wait(connectKey: string, endpoint: Endpoint, target: Target, check: () => void) {
    const writes = this.byTarget.get(connectKey)
    if (!writes) return
    let reconciledPort: number | undefined
    for (const write of [...writes]) {
      if (await write.confirmed) continue
      // Tracker loss can replace the client token while leaving the same HDC route.
      const sameHost = (write.endpoint.host ?? '127.0.0.1') === (endpoint.host ?? '127.0.0.1')
      if (!sameHost || write.endpoint.port !== endpoint.port) continue
      const { forward } = write
      if (!forward) throw new Error('Previous UITest bootstrap write outcome is unconfirmed')
      check()
      const mappings: Array<ControlForward & { target: string }> = await target.listForwards()
      check()
      if (!mappings.some(row => row.target === connectKey && row.local === forward.local && row.remote === forward.remote)) {
        throw new Error('Previous UITest control forward outcome is unconfirmed')
      }
      this.remove(connectKey, writes, write)
      reconciledPort = Number(forward.local.slice('tcp:'.length))
    }
    return reconciledPort
  }

  begin(connectKey: string, endpoint: Endpoint, forward?: ControlForward) {
    let writes = this.byTarget.get(connectKey)
    if (!writes) {
      writes = new Set()
      this.byTarget.set(connectKey, writes)
    }
    const outcome = Promise.withResolvers<boolean>()
    const write = { endpoint, confirmed: outcome.promise, forward }
    writes.add(write)
    return (confirmed: boolean) => {
      if (confirmed) this.remove(connectKey, writes, write)
      outcome.resolve(confirmed)
    }
  }

  private remove(connectKey: string, writes: Set<BootstrapWrite>, write: BootstrapWrite) {
    writes.delete(write)
    if (writes.size === 0 && this.byTarget.get(connectKey) === writes) this.byTarget.delete(connectKey)
  }
}

function scopedShell(connectKey: string, endpoint: Endpoint, writes: BootstrapWrites,
  checkAuthority: () => void, checkWrite: () => void): ScopedShell {
  return async (command, onDispatch) => {
    let finish: ((confirmed: boolean) => void) | undefined
    try {
      const reply = await runFiniteShell(connectKey, command, {
        host: endpoint.host ?? '127.0.0.1', port: endpoint.port, timeoutMs: 5000,
        onDispatch: () => {
          // Cleanup can outlive its caller. Its device authority must still match.
          checkAuthority()
          if (!onDispatch) return
          checkWrite()
          onDispatch()
          finish = writes.begin(connectKey, endpoint)
        },
      })
      finish?.(true)
      return reply
    } catch (error) {
      finish?.(false)
      throw error
    }
  }
}

function nativeVideo(endpoint: Endpoint, connectKey: string, checkRoute?: () => void) {
  return new NativeVideo({
    ...endpoint,
    connectKey,
    resourcesDir: resolveResources('native-video'),
    cacheDir: getUserDataPath('data/native-video'),
    checkRoute,
  })
}

class ScopedCaptureUiDriver extends CaptureUiDriver {
  private users = 0
  private retired = false

  constructor(
    target: Target,
    private readonly current: Valid,
    private readonly shellCommand: ScopedShell,
    private checkInitialBootstrap: (() => void) | undefined,
    private readonly forward: (local: string, remote: string, check: () => void) => Promise<void>,
    private reconciledControlPort?: number,
  ) {
    super(target, resolveResources(`uitestkit_sdk/${CaptureUiDriver.bundledAgentFile}`),
      CaptureUiDriver.bundledAgentVersion, CaptureUiDriver.bundledAgentSha256)
  }

  protected assertCurrentService() {
    if (this.retired || !this.current()) throw new Error('HDC service changed during UITest operation')
  }

  start() {
    const initial = this.checkInitialBootstrap
    const reconciledControlPort = this.reconciledControlPort
    this.reconciledControlPort = undefined
    return super.start({
      shell: this.shellCommand,
      forward: this.forward,
      reconciledControlPort,
      check: () => {
        this.assertCurrentService()
        initial?.()
      },
    })
  }

  finishInitialBootstrap() {
    this.checkInitialBootstrap = undefined
  }

  holdControl() {
    this.assertCurrentService()
    this.users++
    return () => {
      this.users--
      this.closeWhenIdle()
    }
  }

  retireControl() {
    this.retired = true
    this.closeWhenIdle()
  }

  protected canRecoverJpeg() {
    return this.retired && this.current()
  }

  protected get controlUsers() {
    return !this.retired && this.current() ? this.users : undefined
  }

  private closeWhenIdle() {
    if (this.retired && this.users === 0) this.closeControlConnection()
  }

  recoverControl(allowed = always) {
    return super.recoverControl(() => !this.retired && this.current() && allowed())
  }
}

export async function openUiTestDriver(
  client: DeviceClient,
  endpoint: Endpoint,
  connectKey: string,
  background: boolean,
  checkBootstrap: () => void,
  canRecover: Valid,
  writes: BootstrapWrites,
  checkAuthority: () => void,
): Promise<CaptureUiDriver> {
  checkBootstrap()
  const target = await client.getTarget(connectKey)
  checkBootstrap()
  if (target.connectKey !== connectKey || target.client.options !== endpoint) {
    throw new Error('UITest target does not match the requested device and service')
  }

  const shell = scopedShell(connectKey, endpoint, writes, checkAuthority, () => {
    if (existingControlOnly(connectKey)) throw new Error('Cannot modify UITest during capture reconciliation')
  })
  const forward = async (local: string, remote: string, check: () => void) => {
    let finish: ((confirmed: boolean) => void) | undefined
    let definitive = false
    try {
      await target.forward(local, remote, () => {
        check()
        finish = writes.begin(connectKey, endpoint, { local, remote })
      }, {
        timeoutMs: 5000,
        onReply: confirmed => { definitive = confirmed },
      })
    } finally {
      finish?.(definitive)
    }
  }
  // Wait before inventory so a replacement cannot act on stale daemon or route probes.
  const reconciledPort = await writes.wait(connectKey, endpoint, target, checkBootstrap)
  checkBootstrap()
  const driver = new ScopedCaptureUiDriver(target, () => client.options === endpoint, shell,
    checkBootstrap, forward, reconciledPort)
  driver.nativeVideo = nativeVideo(endpoint, connectKey, checkAuthority)
  driver.controlRecovery = new ControlRecovery(shell)

  try {
    await driver.initializeControl(background, canRecover, checkBootstrap)
  } finally {
    driver.finishInitialBootstrap()
  }
  try {
    checkBootstrap()
  } catch (error) {
    driver.retireControl()
    throw error
  }
  return driver
}

interface Entry {
  opening: Promise<CaptureUiDriver>
  consumers: Map<Valid, boolean>
  driver?: CaptureUiDriver
  recovery?: Promise<void>
}

class UiTestTargetDrivers {
  private entry?: Entry
  private restarting = false
  private retired = false

  constructor(
    private readonly service: UiTestServiceDrivers,
    private readonly connectKey: string,
    private readonly open: (
      background: boolean,
      checkBootstrap: () => void,
      canRecover: Valid,
      checkAuthority: () => void,
    ) => Promise<CaptureUiDriver>,
  ) {}

  isCurrent() {
    return !this.retired && this.service.isCurrent()
  }

  assertCurrent() {
    this.service.assertCurrent()
    if (this.retired) throw new Error('HDC device lifetime changed during UITest operation')
  }

  retire() {
    this.retired = true
    this.entry?.driver?.retireControl()
    this.entry = undefined
  }

  available() {
    this.assertCurrent()
    return nativeVideo(this.service.endpoint, this.connectKey).available()
  }

  async restartRetired(previous: ControlRecovery, valid: Valid, exited: () => void) {
    const check = () => {
      this.assertCurrent()
      if (!valid() || this.entry) throw new Error('UITest recovery no longer exclusive')
    }
    check()
    if (this.restarting) throw new Error('UITest recovery already running')
    this.restarting = true
    try {
      return await this.service.restartRetired(this.connectKey, previous, check, exited)
    } finally {
      this.restarting = false
    }
  }

  async acquire(background = false, valid: Valid = always) {
    if (this.restarting) throw new Error('UITest recovery in progress')
    const assertCurrent = () => this.assertCurrent()
    const assertUsable = () => {
      assertCurrent()
      if (!valid()) throw new Error('UITest acquisition cancelled')
    }
    assertUsable()
    const shared = this.entry
    const consumers = shared?.consumers ?? new Map<Valid, boolean>()
    const waiter = () => valid()
    consumers.set(waiter, !background)
    const canRecover = () => {
      if (!this.isCurrent() || existingControlOnly(this.connectKey)) return false
      for (const [check, foreground] of consumers) if (foreground && check()) return true
      return false
    }
    const checkBootstrap = () => {
      assertCurrent()
      for (const check of consumers.keys()) if (check()) return
      throw new Error('UITest acquisition cancelled')
    }
    const entry: Entry = shared ?? {
      consumers,
      opening: Promise.resolve()
        .then(() => this.open(background, checkBootstrap, canRecover, assertCurrent))
        .then(driver => {
          if (!this.isCurrent()) {
            driver.retireControl()
            assertCurrent()
          }
          entry.driver = driver
          return driver
        })
        .catch(error => {
          if (this.entry === entry) this.entry = undefined
          throw error
        }),
    }
    if (!shared) this.entry = entry

    try {
      const driver = await entry.opening
      assertUsable()
      if (shared && !background && driver.nativeVideo && canRecover()) {
        entry.recovery ??= this.recover(driver, canRecover).finally(() => { entry.recovery = undefined })
        await entry.recovery
        assertUsable()
      }
      return driver
    } finally {
      consumers.delete(waiter)
    }
  }

  private async recover(driver: CaptureUiDriver, canRecover: Valid) {
    const release = driver.holdControl()
    try {
      await driver.nativeVideo?.recoverOrphans(true, canRecover)
    } finally {
      release()
    }
  }
}

class UiTestServiceDrivers {
  private readonly targets = new Map<string, UiTestTargetDrivers>()
  private retired = false

  constructor(
    private readonly client: DeviceClient,
    readonly endpoint: Endpoint,
    private readonly open: typeof openUiTestDriver,
    private readonly writes: BootstrapWrites,
  ) {}

  isCurrent() {
    return !this.retired && this.client.options === this.endpoint
  }

  assertCurrent() {
    if (!this.isCurrent()) throw new Error('HDC service changed during UITest operation')
  }

  async restartRetired(key: string, previous: ControlRecovery, check: () => void, exited: () => void) {
    // No ordinary bootstrap or layout read can use this narrowly scoped shell.
    // Block the replacement route until the outcome of each write is known.
    const control = new ControlRecovery(scopedShell(key, this.endpoint, this.writes, check, check))
    const video = nativeVideo(this.endpoint, key, check)
    await control.restartRetired(previous, check, () => video.confirmSocketFree(), exited)
    return control
  }

  bindTarget(connectKey: string) {
    let target = this.targets.get(connectKey)
    if (!target) {
      target = new UiTestTargetDrivers(this, connectKey, (background, check, canRecover, checkAuthority) =>
        this.open(this.client, this.endpoint, connectKey, background, check, canRecover, this.writes, checkAuthority),
      )
      this.targets.set(connectKey, target)
    }
    return target
  }

  retireTarget(connectKey: string) {
    const target = this.targets.get(connectKey)
    this.targets.delete(connectKey)
    target?.retire()
  }

  retire() {
    this.retired = true
    for (const key of this.targets.keys()) this.retireTarget(key)
  }
}

export class UiTestDriverPool {
  private readonly writes = new BootstrapWrites()
  private service?: UiTestServiceDrivers

  constructor(
    private readonly client: DeviceClient,
    private readonly open = openUiTestDriver,
  ) {}

  retire() {
    const service = this.service
    this.service = undefined
    service?.retire()
  }

  current() {
    const endpoint = this.client.options
    if (this.service?.endpoint !== endpoint) {
      this.retire()
      this.service = new UiTestServiceDrivers(this.client, endpoint, this.open, this.writes)
    }
    return this.service
  }
}
