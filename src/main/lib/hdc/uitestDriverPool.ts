import { getUserDataPath, resolveResources } from 'share/main/lib/util'
import { CaptureUiDriver } from './captureDriver'
import { ControlRecovery } from './controlRecovery'
import { runFiniteShell } from './finiteShell'
import { NativeVideo } from './nativeVideo'
import type { DeviceClient } from './serverPort'

type Endpoint = DeviceClient['options']

function nativeVideo(endpoint: Endpoint, connectKey: string) {
  return new NativeVideo({
    ...endpoint,
    connectKey,
    resourcesDir: resolveResources('native-video'),
    cacheDir: getUserDataPath('data/native-video'),
  })
}

class ScopedCaptureUiDriver extends CaptureUiDriver {
  abandonInitialization() {
    this.closeControlConnection()
  }
}

export async function openUiTestDriver(
  client: DeviceClient,
  endpoint: Endpoint,
  connectKey: string,
  background: boolean,
  assertCurrent: () => void,
): Promise<CaptureUiDriver> {
  const target = await client.getTarget(connectKey)
  assertCurrent()
  if (target.connectKey !== connectKey || target.client.options !== endpoint) {
    throw new Error('UITest target does not match the requested device and service')
  }

  const driver = new ScopedCaptureUiDriver(
    target,
    resolveResources('uitestkit_sdk/uitest_agent_v1.1.0.so'),
    '1.1.0',
  )
  driver.nativeVideo = nativeVideo(endpoint, connectKey)
  driver.controlRecovery = new ControlRecovery(command =>
    runFiniteShell(connectKey, command, { host: endpoint.host ?? '127.0.0.1', port: endpoint.port, timeoutMs: 5000 }),
  )

  await driver.initializeControl(background)
  try {
    assertCurrent()
  } catch (error) {
    // No caller has received this driver. Drop its socket and leave the
    // daemon and forward under their existing reuse and recovery policies.
    driver.abandonInitialization()
    throw error
  }
  return driver
}

class UiTestServiceDrivers {
  private readonly entries = new Map<string, Promise<CaptureUiDriver>>()

  constructor(
    private readonly client: DeviceClient,
    readonly endpoint: Endpoint,
    private readonly open: typeof openUiTestDriver,
  ) {}

  isCurrent() {
    return this.client.options === this.endpoint
  }

  assertCurrent() {
    if (!this.isCurrent()) throw new Error('HDC service changed during UITest operation')
  }

  available(connectKey: string) {
    return nativeVideo(this.endpoint, connectKey).available()
  }

  async acquire(connectKey: string, background = false) {
    this.assertCurrent()
    const shared = this.entries.get(connectKey)
    if (shared) {
      const driver = await shared
      this.assertCurrent()
      if (!background) await driver.nativeVideo?.recoverOrphans(true)
      this.assertCurrent()
      return driver
    }

    const assertCurrent = () => this.assertCurrent()
    const opening = this.open(this.client, this.endpoint, connectKey, background, assertCurrent)
    this.entries.set(connectKey, opening)
    try {
      return await opening
    } catch (error) {
      this.entries.delete(connectKey)
      throw error
    }
  }
}

export class UiTestDriverPool {
  private service?: UiTestServiceDrivers

  constructor(
    private readonly client: DeviceClient,
    private readonly open = openUiTestDriver,
  ) {}

  current() {
    // The app's DeviceClient delegates to the active hdckit client. Its
    // options object is stable for that client and changes on replacement.
    const endpoint = this.client.options
    if (this.service?.endpoint !== endpoint) {
      this.service = new UiTestServiceDrivers(this.client, endpoint, this.open)
    }
    return this.service
  }
}
