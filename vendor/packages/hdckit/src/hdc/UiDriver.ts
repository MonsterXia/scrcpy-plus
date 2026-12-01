import path from 'path'
import trim from 'licia/trim'
import contain from 'licia/contain'
import Target from './Target'
import cmpVersion from 'licia/cmpVersion'
import toNum from 'licia/toNum'
import getPort from 'licia/getPort'
import sleep from 'licia/sleep'
import Connection from './UiTestConnection'
import Emitter from 'licia/Emitter'
import singleton from 'licia/singleton'

const SDK_PATH = path.join(
  __dirname,
  '../../uitestkit_sdk/uitest_agent_v1.1.0.so'
)
const SDK_VERSION = '1.1.0'
const AGENT_PATH = '/data/local/tmp/agent.so'

export default class UiDriver extends Emitter {
  protected allowDaemonRestart = true
  private readonly target: Target
  private connection: Connection = null
  private driverName: string = ''
  private port: number = 0
  private sdkVersion = SDK_VERSION
  private sdkPath = SDK_PATH
  private captureScreenCallback: (sessionId: number, message: Buffer) => void =
    null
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
    if (this.connection) {
      this.connection.end()
      this.connection = null
    }
    const uiTestPid = trim(await this.shell('pidof uitest'))
    if (uiTestPid && !/^\d+(?:\s+\d+)*$/.test(uiTestPid)) throw new Error('UITest process inventory unconfirmed')
    if (uiTestPid) {
      await this.shell(`kill -9 ${uiTestPid}`)
    }
  }
  protected closeControlConnection() {
    this.connection?.end()
    this.connection = null
  }
  // Caller must first confirm that the old device control process has ended.
  protected clearStoppedCapture() {
    this.closeControlConnection()
    if (this.captureScreenCallback) this.off('message', this.captureScreenCallback)
    this.captureScreenCallback = null
    this.driverName = ''
  }
  async startCaptureScreen(
    callback: (message: Buffer) => void,
    options: { scale: number } = { scale: 1 }
  ) {
    if (options.scale >= 1 || options.scale <= 0) {
      delete options.scale
    }
    const { sessionId } = await this.send('Captures', 'startCaptureScreen', {
      options,
    })
    if (this.captureScreenCallback) {
      throw new Error('Capture screen is already started')
    }
    this.captureScreenCallback = (id, message) => {
      if (id === sessionId) {
        callback(message)
      }
    }
    this.on('message', this.captureScreenCallback)
  }
  async stopCaptureScreen() {
    await this.send('Captures', 'stopCaptureScreen', {}, 3000)
    if (this.captureScreenCallback) {
      this.off('message', this.captureScreenCallback)
      this.captureScreenCallback = null
    }
  }
  captureLayout() {
    return this.send('Captures', 'captureLayout').then(({ result }) => result)
  }
  getDisplaySize() {
    return this.send('CtrlCmd', 'getDisplaySize').then(({ result }) => result)
  }
  async touchDown(x: number, y: number) {
    await this.send('Gestures', 'touchDown', { x, y })
  }
  async touchMove(x: number, y: number) {
    await this.send('Gestures', 'touchMove', { x, y })
  }
  async touchUp(x: number, y: number) {
    await this.send('Gestures', 'touchUp', { x, y })
  }
  async inputText(text: string, x = 0, y = 0) {
    await this.send('callHypiumApi', 'inputText', [{ x, y }, text])
  }
  private send = async (
    method: string,
    api: string,
    args: any = {},
    timeout = 10000
  ): Promise<any> => {
    // A missing reply has an unknown device-side result. Never replay input
    // or kill UITest here (the native video extension may share that process).
    const connection = await this.getConnection()
    const module = 'com.ohos.devicetest.hypiumApiHelper'
    const params = method === 'callHypiumApi'
      ? { api: `Driver.${api}`, this: this.driverName, args, message_type: 'hypium' }
      : { api, args }
    return connection.sendMessage({ module, method, params }, timeout)
  }

  private getConnection = singleton(async (): Promise<Connection> => {
    let { connection } = this

    if (!connection) {
      const launched = await this.start()
      const deadline = Date.now() + 3000
      // Only retry the read-only bootstrap handshake after our own launch.
      // HDC may accept TCP before the device daemon is ready. User RPCs are
      // never replayed and existing-server failures retain their normal path.
      for (;;) {
        connection = new Connection()
        const candidate = connection
        connection.setOnClose(() => {
          if (this.connection === candidate) this.connection = null
        })
        connection.setOnMessage((sessionId, message) => {
          this.emit('message', sessionId, message)
        })
        try {
          await connection.connect(this.port, launched ? Math.max(1, Math.min(1000, deadline - Date.now())) : 3000)
          const { result } = await connection.sendMessage(
            {
              module: 'com.ohos.devicetest.hypiumApiHelper',
              method: 'callHypiumApi',
              params: {
                api: 'Driver.create',
                this: null,
                args: [],
                message_type: 'hypium',
              },
            },
            launched ? Math.max(1, Math.min(1000, deadline - Date.now())) : 1000
          )
          this.driverName = result
          this.connection = connection
          break
        } catch (error) {
          connection.end()
          if (!launched || Date.now() >= deadline) throw error
          await sleep(Math.min(50, deadline - Date.now()))
        }
      }
    }

    return connection
  })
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
    const output = trim(await this.shell(
      `if [ -f ${AGENT_PATH} ]; then grep -a UITEST_AGENT_LIBRARY ${AGENT_PATH}; result=$?; [ "$result" -le 1 ] && echo UITEST_AGENT_INSPECTED; elif [ ! -e ${AGENT_PATH} ]; then echo UITEST_AGENT_MISSING; fi`
    ))
    if (output === 'UITEST_AGENT_MISSING') return true
    if (!output.endsWith('UITEST_AGENT_INSPECTED')) throw new Error('UITest SDK inspection unconfirmed')
    const result = trim(output.slice(0, -'UITEST_AGENT_INSPECTED'.length))
    if (!contain(result, 'UITEST_AGENT_LIBRARY')) {
      return true
    }
    const deviceSdkVersion = getSdkVersion(result)
    if (!/^\d+(?:\.\d+)+$/.test(deviceSdkVersion)) throw new Error('UITest SDK version unconfirmed')
    // Agent minor versions select different protocols (1.1 TCP vs 1.2 Unix).
    // A numerically newer agent is not necessarily compatible with this client.
    const family = (version: string) => version.split('.').slice(0, 2).join('.')
    const incompatible = family(deviceSdkVersion) !== family(this.sdkVersion)
    // Recovery checks TCP peers for the supported protocol. They cannot prove
    // that a different protocol (for example Unix sockets) is idle.
    if (daemonActive && incompatible) {
      throw new Error('An existing UITest daemon uses an incompatible protocol; close the other debugging tool before retrying')
    }
    return incompatible ||
      cmpVersion(deviceSdkVersion, this.sdkVersion) < 0
  }
  private async updateSdk() {
    await this.shell(`rm ${AGENT_PATH}`)
    await this.target.sendFile(this.sdkPath, AGENT_PATH)
  }
  private async shell(command: string) {
    const connection = await this.target.shell(command)
    const output = (await connection.readAll()).toString()
    if (/\[Fail\]|\[E\d{6}\]|permission denied/i.test(output)) throw new Error('UITest device command failed')
    return output
  }
}

function getSdkVersion(raw: string) {
  // New Hypium agents use a compatibility prefix, e.g. v0.0.0#1.2.5.
  // Keep malformed/ambiguous inspections closed rather than guessing a version
  // and authorizing replacement of a device resource.
  const match = /^UITEST_AGENT_LIBRARY@v(\d+\.\d+\.\d+)(?:#(\d+\.\d+\.\d+))?$/.exec(trim(raw))
  return match ? match[2] || match[1] : ''
}
