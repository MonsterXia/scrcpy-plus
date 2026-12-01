import type Client from './Client'
import type Connection from './Connection'
import GetParametersCommand from './command/GetParametersCommand'
import ShellCommand from './command/ShellCommand'
import filter from 'licia/filter'
import { FileSendCommand, FileRecvCommand } from './command/file'
import { InstallCommand, UninstallCommand } from './command/install'
import { ForwardPortCommand, RemoveForwardPortCommand } from './command/forward'
import { ReversePortCommand } from './command/reverse'
import UiDriver from './UiDriver'
import { HilogCommand } from './command/HilogCommand'

export default class Target {
  private ready = false
  private probing?: Promise<boolean>
  constructor(readonly client: Client, readonly connectKey: string) {}

  async transport() {
    const deadline = Date.now() + 10_000
    while (!this.ready) {
      this.probing ??= this.probe().finally(() => { this.probing = undefined })
      if (await this.probing) break
      if (Date.now() >= deadline) throw new Error('Wait timed out after 10000 ms')
      await new Promise<void>(resolve => setTimeout(resolve, 1000))
    }
    return this.client.connection(this.connectKey)
  }

  private async probe(): Promise<boolean> {
    const channel = await this.client.connection(this.connectKey)
    await new ShellCommand(channel).execute('echo ready\n')
    this.ready = !(await channel.readAll()).includes('E000004')
    return this.ready
  }

  async getParameters() {
    const channel = await this.transport()
    return new GetParametersCommand(channel).execute()
  }

  async shell(command: string): Promise<Connection> {
    const channel = await this.transport()
    return new ShellCommand(channel).execute(command)
  }
  private get server() {
    const { host, port } = this.client.options
    return host && port ? `${host}:${port}` : undefined
  }
  sendFile(local: string, remote: string) {
    return new FileSendCommand(
      this.connectKey,
      this.client.options.bin, this.server
    ).execute(local, remote)
  }
  recvFile(remote: string, local: string) {
    return new FileRecvCommand(
      this.connectKey,
      this.client.options.bin, this.server
    ).execute(remote, local)
  }
  install(hap: string) {
    return new InstallCommand(this.connectKey, this.client.options.bin, this.server).execute(
      hap
    )
  }
  uninstall(bundleName: string) {
    return new UninstallCommand(
      this.connectKey,
      this.client.options.bin, this.server
    ).execute(bundleName)
  }
  forward(local: string, remote: string) {
    return this.transport().then((transport) =>
      new ForwardPortCommand(transport).execute(local, remote)
    )
  }
  async listForwards() {
    const forwards = await this.client.listForwards()
    return filter(forwards, (forward) => forward.target === this.connectKey)
  }
  removeForward(local: string, remote: string) {
    return this.transport().then((transport) =>
      new RemoveForwardPortCommand(transport).execute(local, remote)
    )
  }
  reverse(remote: string, local: string) {
    return this.transport().then((transport) =>
      new ReversePortCommand(transport).execute(remote, local)
    )
  }
  async listReverses() {
    const reverses = await this.client.listReverses()
    return filter(reverses, (reverse) => reverse.target === this.connectKey)
  }
  removeReverse(remote: string, local: string) {
    return this.transport().then((transport) =>
      new RemoveForwardPortCommand(transport).execute(remote, local)
    )
  }
  async createUiDriver(sdkPath?: string, sdkVersion?: string) {
    return new UiDriver(this, sdkPath, sdkVersion)
  }
  async openHilog(options: { clear?: boolean } = {}) {
    if (options.clear) {
      const connection = await this.shell('hilog -r')
      await connection.readAll()
    }
    return this.transport().then((transport) =>
      new HilogCommand(transport).execute()
    )
  }
}
