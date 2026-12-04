import type Client from './Client'
import type Connection from './Connection'
import type ExecCommand from './ExecCommand'
import GetParametersCommand from './command/GetParametersCommand'
import ShellCommand from './command/ShellCommand'
import { FileSendCommand, FileRecvCommand } from './command/file'
import { InstallCommand, UninstallCommand } from './command/install'
import { ForwardPortCommand, RemoveForwardPortCommand } from './command/forward'
import type { ForwardAcknowledgement } from './portMapping'
import { ReversePortCommand } from './command/reverse'
import UiDriver from './UiDriver'
import { HilogCommand } from './command/HilogCommand'
import type Hilog from './Hilog'

async function removeMapping(target: Target, source: string, destination: string): Promise<void> {
  const channel = await target.transport()
  await new RemoveForwardPortCommand(channel).execute(source, destination)
}

function nativeCommand<T extends ExecCommand<void>>(
  target: Target, Command: new (key: string, bin?: string, server?: string) => T
): T {
  const { host, port, bin } = target.client.options
  const server = host && port ? [host, port].join(':') : undefined
  return new Command(target.connectKey, bin, server)
}

export default class Target {
  private ready = false
  #probing?: Promise<boolean>
  constructor(readonly client: Client, readonly connectKey: string) {}

  async transport() {
    const deadline = Date.now() + 10_000
    while (!this.ready) {
      this.#probing ??= this.#probe().finally(() => { this.#probing = undefined })
      if (await this.#probing) break
      if (Date.now() >= deadline) throw new Error('Wait timed out after 10000 ms')
      await new Promise<void>(resolve => setTimeout(resolve, 1000))
    }
    return this.client.connection(this.connectKey)
  }

  async #probe(): Promise<boolean> {
    const channel = await this.client.connection(this.connectKey)
    await new ShellCommand(channel).execute('echo ready\n')
    this.ready = !(await channel.readAll()).includes('E000004')
    return this.ready
  }

  async getParameters() {
    const channel = await this.transport()
    return new GetParametersCommand(channel).execute()
  }

  async shell(command: string, beforeDispatch?: () => void): Promise<Connection> {
    const channel = await this.transport()
    return new ShellCommand(channel).execute(command, beforeDispatch)
  }
  sendFile(local: string, remote: string): Promise<void> {
    return nativeCommand(this, FileSendCommand).execute(local, remote)
  }
  recvFile(remote: string, local: string): Promise<void> {
    return nativeCommand(this, FileRecvCommand).execute(remote, local)
  }
  install(hap: string): Promise<void> {
    return nativeCommand(this, InstallCommand).execute(hap)
  }
  uninstall(bundleName: string): Promise<void> {
    return nativeCommand(this, UninstallCommand).execute(bundleName)
  }
  async forward(local: string, remote: string, onDispatch?: () => void, acknowledgement?: ForwardAcknowledgement): Promise<void> {
    const channel = await this.transport()
    await new ForwardPortCommand(channel).execute(local, remote, onDispatch, acknowledgement)
  }
  async listForwards(): Promise<any> {
    return (await this.client.listForwards()).filter(row => row.target === this.connectKey)
  }
  removeForward(local: string, remote: string): Promise<void> {
    return removeMapping(this, local, remote)
  }
  async reverse(remote: string, local: string): Promise<void> {
    const channel = await this.transport()
    await new ReversePortCommand(channel).execute(remote, local)
  }
  async listReverses(): Promise<any> {
    return (await this.client.listReverses()).filter(row => row.target === this.connectKey)
  }
  removeReverse(remote: string, local: string): Promise<void> {
    return removeMapping(this, remote, local)
  }
  createUiDriver(sdkPath?: string, sdkVersion?: string): Promise<UiDriver> {
    return Promise.resolve().then(() => new UiDriver(this, sdkPath, sdkVersion))
  }
  async openHilog(
    { clear, beforeDispatch }: { clear?: boolean; beforeDispatch?: () => void } = {},
  ): Promise<Hilog> {
    if (clear) {
      const clearing = await this.shell('hilog -r', beforeDispatch)
      await clearing.readAll()
    }
    const stream = await this.transport()
    return new HilogCommand(stream).execute(beforeDispatch)
  }
}
