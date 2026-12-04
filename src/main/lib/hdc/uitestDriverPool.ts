import { getUserDataPath, resolveResources } from 'share/main/lib/util'
import { CaptureUiDriver } from './captureDriver'
import { ControlRecovery } from './controlRecovery'
import { runFiniteShell } from './finiteShell'
import { NativeVideo } from './nativeVideo'
import type { DeviceClient } from './serverPort'

type Endpoint = DeviceClient['options']
type Valid = () => boolean
type ScopedShell = (command: string, onDispatch?: () => void) => Promise<string>
const always = () => true

function nativeVideo(endpoint: Endpoint, connectKey: string) {
  return new NativeVideo({
    ...endpoint,
    connectKey,
    resourcesDir: resolveResources('native-video'),
    cacheDir: getUserDataPath('data/native-video'),
  })
}

class ScopedCaptureUiDriver extends CaptureUiDriver {
  private users = 0
  private retired = false

  constructor(
    target: Awaited<ReturnType<DeviceClient['getTarget']>>,
    private readonly current: Valid,
    private readonly shellCommand: ScopedShell,
    private checkInitialBootstrap?: () => void,
  ) {
    super(target, resolveResources('uitestkit_sdk/uitest_agent_v1.1.0.so'), '1.1.0')
  }

  protected assertCurrentService() {
    if (this.retired || !this.current()) throw new Error('HDC service changed during UITest operation')
  }

  start() {
    const initial = this.checkInitialBootstrap
    return super.start({
      shell: this.shellCommand,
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
): Promise<CaptureUiDriver> {
  checkBootstrap()
  const target = await client.getTarget(connectKey)
  checkBootstrap()
  if (target.connectKey !== connectKey || target.client.options !== endpoint) {
    throw new Error('UITest target does not match the requested device and service')
  }

  const shell: ScopedShell = (command, onDispatch) => runFiniteShell(connectKey, command, {
    host: endpoint.host ?? '127.0.0.1', port: endpoint.port, timeoutMs: 5000, onDispatch,
  })
  const driver = new ScopedCaptureUiDriver(target, () => client.options === endpoint, shell, checkBootstrap)
  driver.nativeVideo = nativeVideo(endpoint, connectKey)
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
  private retired = false

  constructor(
    private readonly service: UiTestServiceDrivers,
    private readonly connectKey: string,
    private readonly open: (
      background: boolean,
      checkBootstrap: () => void,
      canRecover: Valid,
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

  async acquire(background = false, valid: Valid = always) {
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
      if (!this.isCurrent()) return false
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
        .then(() => this.open(background, checkBootstrap, canRecover))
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
      if (shared && !background && driver.nativeVideo) {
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
  ) {}

  isCurrent() {
    return !this.retired && this.client.options === this.endpoint
  }

  assertCurrent() {
    if (!this.isCurrent()) throw new Error('HDC service changed during UITest operation')
  }

  bindTarget(connectKey: string) {
    let target = this.targets.get(connectKey)
    if (!target) {
      target = new UiTestTargetDrivers(this, connectKey, (background, check, canRecover) =>
        this.open(this.client, this.endpoint, connectKey, background, check, canRecover),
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
      this.service = new UiTestServiceDrivers(this.client, endpoint, this.open)
    }
    return this.service
  }
}
