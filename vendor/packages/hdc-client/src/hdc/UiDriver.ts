import path from 'path'
import { inspectAgentCommand, requiresAgentUpdate } from './agentCompatibility'
import { checkedAgentDigest, replaceAgentFile } from './agentInstall'
import Target from './Target'
import { controlPort, type ControlForward } from './controlPort'
import { readDaemonPids } from './daemonInventory'
import { prepareDaemon } from './daemonPreparation'
import { stopDaemon } from './daemonStop'
import { checkedDeviceReply, readDeviceCommand } from './deviceCommand'
import { setTimeout as delay } from 'node:timers/promises'
import Connection from './UiTestConnection'
import ScreenCapture from './ScreenCapture'
import Emitter from '@scrcpy-plus/utilities/Emitter'

type Bootstrap = {
  shell: (command: string, onDispatch?: () => void) => Promise<string>
  check: () => void
  forward?: ControlForward
  reconciledControlPort?: number
}

type ReadCommand = (command: string) => Promise<string>

const helperModule = 'com.ohos.devicetest.hypiumApiHelper'
function hypiumCall(api: string, receiver: string | null, args: object) {
  return {
    module: helperModule,
    method: 'callHypiumApi',
    params: { api, this: receiver, args, message_type: 'hypium' },
  }
}

export default class UiDriver extends Emitter {
  static readonly bundledAgentVersion = '1.1.3'
  static readonly bundledAgentFile = `uitest_agent_v${UiDriver.bundledAgentVersion}.so`
  static readonly bundledAgentSha256 = '6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53'
  protected allowDaemonRestart = true
  private connection: Connection = null
  #opening?: Promise<Connection>
  #preparation?: Promise<boolean>
  #bootstrap?: AbortController
  private driverName: string = ''
  private port: number = 0
  private readonly sdkVersion: string
  private readonly sdkPath: string
  readonly #screenCapture = new ScreenCapture(this, (api, args, timeout, onDispatch) =>
    this.send('Captures', api, args, timeout, onDispatch)
  )
  constructor(
    private readonly target: Target,
    sdkPath?: string,
    sdkVersion?: string,
    private readonly sdkSha256 = sdkPath ? undefined : UiDriver.bundledAgentSha256,
  ) {
    super()
    // This private package builds to vendor/packages/hdc-client/dist/hdc. The
    // packaged desktop supplies its own path to the same verified agent.
    this.sdkPath = sdkPath || path.resolve(
      __dirname, '../../../../../resources/uitestkit_sdk', UiDriver.bundledAgentFile
    )
    this.sdkVersion = sdkVersion || UiDriver.bundledAgentVersion
  }
  async start(bootstrap?: Bootstrap) {
    const read: ReadCommand = bootstrap
      ? async command => checkedDeviceReply(await bootstrap.shell(command))
      : command => this.shell(command)
    const write: ReadCommand = bootstrap
      ? async command => {
        bootstrap.check()
        return checkedDeviceReply(await bootstrap.shell(command, bootstrap.check))
      }
      : read
    const pids = await readDaemonPids(read)
    const launched = await prepareDaemon(pids, {
      needsAgentUpdate: async running => {
        const update = await this.shouldUpdateSdk(running, read)
        // Do not interrupt an older daemon for a missing or stale replacement.
        // Installation verifies the input again before sending it.
        if (running && update && this.sdkSha256) await checkedAgentDigest(this.sdkPath, this.sdkSha256)
        return update
      },
      canRestart: () => this.allowDaemonRestart,
      run: write,
      installAgent: () => this.updateSdk(read, write, bootstrap?.check),
    })
    bootstrap?.check()
    this.port = bootstrap?.reconciledControlPort ?? await this.forwardTcp(8012, bootstrap?.check, bootstrap?.forward)
    return launched
  }
  async stop() {
    this.closeControlConnection()
    await stopDaemon(command => this.shell(command))
  }
  protected closeControlConnection() {
    this.#bootstrap?.abort(new Error('UITest control connection closed'))
    this.#opening = undefined
    this.#bootstrap = undefined
    this.connection?.end()
    this.connection = null
  }
  // Subclasses can pin a check to the live channel without opening a new one.
  protected get controlConnectionIdentity(): object | null {
    return this.connection
  }
  // Caller must confirm process exit or a capture stop on a verified replacement channel.
  protected clearStoppedCapture() {
    this.closeControlConnection()
    this.#screenCapture.detach()
    this.driverName = ''
  }
  startCaptureScreen(
    callback: (message: Buffer) => void, options: { scale: number } = { scale: 1 }, onDispatch?: () => void
  ) {
    return this.#screenCapture.start(callback, options, onDispatch)
  }
  stopCaptureScreen() {
    return this.#screenCapture.stop()
  }
  async captureLayout(): Promise<any> {
    const reply = await this.send('Captures', 'captureLayout')
    return reply.result
  }
  async getDisplaySize(): Promise<any> {
    const reply = await this.send('CtrlCmd', 'getDisplaySize')
    return reply.result
  }
  touchDown(x: number, y: number, onDispatch?: () => void) {
    return this.#touch('touchDown', x, y, onDispatch)
  }
  touchMove(x: number, y: number, onDispatch?: () => void) {
    return this.#touch('touchMove', x, y, onDispatch)
  }
  touchUp(x: number, y: number, onDispatch?: () => void) {
    return this.#touch('touchUp', x, y, onDispatch)
  }
  async #touch(api: 'touchDown' | 'touchMove' | 'touchUp', x: number, y: number, onDispatch?: () => void) {
    await this.send('Gestures', api, { x, y }, undefined, onDispatch)
  }
  inputText(text: string, x = 0, y = 0): Promise<void> {
    const parameters: [{ x: number; y: number }, string] = [{ x, y }, text]
    return this.send('callHypiumApi', 'inputText', parameters).then(() => undefined)
  }

  private send = async (
    method: 'Captures' | 'CtrlCmd' | 'Gestures' | 'callHypiumApi',
    api: string, args: object = {}, timeout = 10_000, onDispatch?: () => void
  ) => {
    const connection = await this.getConnection()
    onDispatch?.()
    if (method === 'callHypiumApi') {
      return connection.sendMessage(hypiumCall(`Driver.${api}`, this.driverName, args), timeout)
    }
    return connection.sendMessage({ module: helperModule, method, params: { api, args } }, timeout)
  }

  private getConnection(): Promise<Connection> {
    if (this.connection) return Promise.resolve(this.connection)
    if (this.#opening) return this.#opening
    const bootstrap = new AbortController()
    this.#bootstrap = bootstrap
    // Closing a generation rejects its waiters immediately, even if HDC is
    // still preparing the device. A new generation joins that preparation.
    const cancelled = new Promise<never>((_, reject) => {
      bootstrap.signal.addEventListener('abort', () => reject(bootstrap.signal.reason), { once: true })
    })
    this.#opening = Promise.race([this.#open(bootstrap.signal), cancelled]).finally(() => {
      if (this.#bootstrap === bootstrap) {
        this.#opening = undefined
        this.#bootstrap = undefined
      }
    })
    return this.#opening
  }

  async #open(signal: AbortSignal): Promise<Connection> {
    this.#preparation ??= this.start().finally(() => { this.#preparation = undefined })
    const launched = await this.#preparation
    const expires = Date.now() + 3000
    const attemptTimeout = () => Math.max(1, Math.min(1000, expires - Date.now()))
    for (;;) {
      signal.throwIfAborted()
      const channel = new Connection()
      const end = () => channel.end()
      signal.addEventListener('abort', end, { once: true })
      let retired = false
      channel.setOnClose(() => {
        retired = true
        if (this.connection === channel) this.connection = null
      })
      channel.setOnMessage((id, frame) => this.emit('message', id, frame))
      try {
        await channel.connect(this.port, launched ? attemptTimeout() : 3000)
        const reply = await channel.sendMessage(
          hypiumCall('Driver.create', null, []), launched ? attemptTimeout() : 1000
        )
        signal.throwIfAborted()
        if (retired) throw Object.assign(new Error('UITest connection closed'), { code: 'UITEST_TRANSPORT' })
        this.driverName = reply.result
        this.connection = channel
        return channel
      } catch (error) {
        end()
        signal.throwIfAborted()
        const remaining = expires - Date.now()
        if (!launched || remaining <= 0) throw error
        await delay(Math.min(50, remaining), undefined, { signal })
      } finally {
        signal.removeEventListener('abort', end)
      }
    }
  }
  private forwardTcp(port: number, check?: () => void, forward?: ControlForward) {
    return controlPort(this.target, port, check, forward)
  }
  private async shouldUpdateSdk(daemonActive = false, read: ReadCommand = command => this.shell(command)) {
    const inspection = await read(inspectAgentCommand)
    return requiresAgentUpdate(inspection, this.sdkVersion, daemonActive)
  }
  private updateSdk(read: ReadCommand = command => this.shell(command), write = read, check?: () => void) {
    const transfer = {
      sendFile: (local: string, remote: string) => {
        check?.()
        return this.target.sendFile(local, remote)
      },
    }
    return replaceAgentFile(transfer, this.sdkPath, read, this.sdkVersion, write, this.sdkSha256)
  }
  private shell(command: string) {
    return readDeviceCommand(this.target, command)
  }
}
