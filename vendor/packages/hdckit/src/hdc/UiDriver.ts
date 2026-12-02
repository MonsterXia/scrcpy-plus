import path from 'path'
import trim from 'licia/trim'
import { agentFile, inspectAgentCommand, requiresAgentUpdate } from './agentCompatibility'
import Target from './Target'
import toNum from 'licia/toNum'
import getPort from 'licia/getPort'
import { setTimeout as delay } from 'node:timers/promises'
import Connection from './UiTestConnection'
import ScreenCapture from './ScreenCapture'
import Emitter from 'licia/Emitter'

const helperModule = 'com.ohos.devicetest.hypiumApiHelper'
function hypiumCall(api: string, receiver: string | null, args: object) {
  return {
    module: helperModule,
    method: 'callHypiumApi',
    params: { api, this: receiver, args, message_type: 'hypium' },
  }
}

const SDK_PATH = path.join(
  __dirname,
  '../../uitestkit_sdk/uitest_agent_v1.1.0.so'
)
const SDK_VERSION = '1.1.0'

export default class UiDriver extends Emitter {
  protected allowDaemonRestart = true
  private readonly target: Target
  private connection: Connection = null
  #opening?: Promise<Connection>
  #preparation?: Promise<boolean>
  #bootstrap?: AbortController
  private driverName: string = ''
  private port: number = 0
  private sdkVersion = SDK_VERSION
  private sdkPath = SDK_PATH
  readonly #screenCapture = new ScreenCapture(this, (api, args, timeout) =>
    this.send('Captures', api, args, timeout)
  )
  constructor(target: Target, sdkPath?: string, sdkVersion?: string) {
    super()
    this.target = target
    if (sdkPath) {
      this.sdkPath = sdkPath
    }
    if (sdkVersion) {
      this.sdkVersion = sdkVersion
    }
  }
  async start() {
    let launched = false
    let uiTestPid = trim(await this.shell('pidof uitest'))
    if (uiTestPid && !/^\d+(?:\s+\d+)*$/.test(uiTestPid)) throw new Error('UITest process inventory unconfirmed')
    const shouldUpdateSdk = await this.shouldUpdateSdk(Boolean(uiTestPid))
    if (uiTestPid && shouldUpdateSdk && !this.allowDaemonRestart) {
      throw Object.assign(new Error('Background preparation cannot replace an existing UITest daemon'), {
        code: 'UITEST_SDK_UPDATE_REQUIRED',
      })
    }
    if (!uiTestPid || shouldUpdateSdk) {
      await this.shell('param set persist.ace.testmode.enabled 1')

      if (shouldUpdateSdk) {
        if (uiTestPid) {
          await this.shell(`kill -9 ${uiTestPid}`)
          uiTestPid = ''
        }
        await this.updateSdk()
      }

      if (!uiTestPid) {
        await this.shell('uitest start-daemon singleness')
        launched = true
      }
    }

    this.port = await this.forwardTcp(8012)
    return launched
  }
  async stop() {
    this.closeControlConnection()
    const uiTestPid = trim(await this.shell('pidof uitest'))
    if (uiTestPid && !/^\d+(?:\s+\d+)*$/.test(uiTestPid)) throw new Error('UITest process inventory unconfirmed')
    if (uiTestPid) {
      await this.shell(`kill -9 ${uiTestPid}`)
    }
  }
  protected closeControlConnection() {
    this.#bootstrap?.abort(new Error('UITest control connection closed'))
    this.#opening = undefined
    this.#bootstrap = undefined
    this.connection?.end()
    this.connection = null
  }
  // Caller must first confirm that the old device control process has ended.
  protected clearStoppedCapture() {
    this.closeControlConnection()
    this.#screenCapture.detach()
    this.driverName = ''
  }
  startCaptureScreen(callback: (message: Buffer) => void, options: { scale: number } = { scale: 1 }) {
    return this.#screenCapture.start(callback, options)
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
  touchDown(x: number, y: number) {
    return this.#touch('touchDown', x, y)
  }
  touchMove(x: number, y: number) {
    return this.#touch('touchMove', x, y)
  }
  touchUp(x: number, y: number) {
    return this.#touch('touchUp', x, y)
  }
  async #touch(api: 'touchDown' | 'touchMove' | 'touchUp', x: number, y: number) {
    await this.send('Gestures', api, { x, y })
  }
  inputText(text: string, x = 0, y = 0): Promise<void> {
    const parameters: [{ x: number; y: number }, string] = [{ x, y }, text]
    return this.send('callHypiumApi', 'inputText', parameters).then(() => undefined)
  }

  private send = async (
    method: 'Captures' | 'CtrlCmd' | 'Gestures' | 'callHypiumApi',
    api: string, args: object = {}, timeout = 10_000
  ) => {
    const connection = await this.getConnection()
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
  private async forwardTcp(p: number) {
    const { target } = this
    const remote = `tcp:${p}`
    const forwards = await target.listForwards()

    for (let i = 0, len = forwards.length; i < len; i++) {
      const forward = forwards[i]
      if (forward.remote === remote) {
        return toNum(forward.local.replace('tcp:', ''))
      }
    }

    const port = await getPort()
    const local = `tcp:${port}`
    await target.forward(local, remote)

    return port
  }
  private async shouldUpdateSdk(daemonActive = false) {
    const inspection = await this.shell(inspectAgentCommand)
    return requiresAgentUpdate(inspection, this.sdkVersion, daemonActive)
  }
  private async updateSdk() {
    await this.shell(`rm ${agentFile}`)
    await this.target.sendFile(this.sdkPath, agentFile)
  }
  private async shell(command: string) {
    const connection = await this.target.shell(command)
    const output = (await connection.readAll()).toString()
    if (/\[Fail\]|\[E\d{6}\]|permission denied/i.test(output)) throw new Error('UITest device command failed')
    return output
  }
}
