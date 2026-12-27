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
import { setTimeout as delay } from 'node:timers/promises'

async function removeMapping(target: Target, source: string, destination: string, onDispatch?: () => void): Promise<void> {
  const channel = await target.transport()
  await new RemoveForwardPortCommand(channel).execute(source, destination, onDispatch)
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

  async transport(owner?: AbortSignal) {
    const deadline = Date.now() + 10_000
    while (!this.ready) {
      owner?.throwIfAborted()
      const probing = owner
        ? this.#probe(deadline, owner)
        : this.#probing ??= this.#probe(deadline).finally(() => { this.#probing = undefined })
      if (await probing) break
      if (Date.now() >= deadline) throw new Error('Wait timed out after 10000 ms')
      const remaining = deadline - Date.now()
      const wait = Math.min(1000, remaining)
      if (owner) await delay(wait, undefined, { signal: owner })
      else await new Promise<void>(resolve => setTimeout(resolve, wait))
    }
    const controller = new AbortController()
    const signal = owner ? AbortSignal.any([owner, controller.signal]) : controller.signal
    const timer = setTimeout(() => controller.abort(new Error('Wait timed out after 10000 ms')),
      Math.max(1, deadline - Date.now()))
    try {
      return await this.client.connection(this.connectKey, signal)
    } finally {
      clearTimeout(timer)
    }
  }

  async #probe(deadline: number, owner?: AbortSignal): Promise<boolean> {
    const controller = new AbortController()
    const signal = owner ? AbortSignal.any([owner, controller.signal]) : controller.signal
    const timer = setTimeout(() => controller.abort(new Error('Wait timed out after 10000 ms')),
      Math.max(1, deadline - Date.now()))
    let channel: Connection | undefined
    const abort = () => channel?.socket?.destroy(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      channel = await this.client.connection(this.connectKey, signal)
      if (signal.aborted) abort()
      signal.throwIfAborted()
      await new ShellCommand(channel).execute('echo ready\n')
      const reply = await channel.readAll()
      signal.throwIfAborted()
      this.ready = !reply.includes('E000004')
      return this.ready
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
  }

  async getParameters() {
    const channel = await this.transport()
    return new GetParametersCommand(channel).execute()
  }

  async shell(command: string, beforeDispatch?: () => void, owner?: AbortSignal): Promise<Connection> {
    const channel = await this.transport(owner)
    return new ShellCommand(channel).execute(command, beforeDispatch)
  }
  sendFile(local: string, remote: string): Promise<void> {
    return nativeCommand(this, FileSendCommand).execute(local, remote)
  }
  recvFile(remote: string, local: string): Promise<void> {
    return nativeCommand(this, FileRecvCommand).execute(remote, local)
  }
  install(hap: string, beforeDispatch?: () => void): Promise<void> {
    return nativeCommand(this, InstallCommand).execute(hap, beforeDispatch)
  }
  uninstall(bundleName: string, beforeDispatch?: () => void): Promise<void> {
    return nativeCommand(this, UninstallCommand).execute(bundleName, beforeDispatch)
  }
  async forward(local: string, remote: string, onDispatch?: () => void, acknowledgement?: ForwardAcknowledgement): Promise<void> {
    const channel = await this.transport()
    await new ForwardPortCommand(channel).execute(local, remote, onDispatch, acknowledgement)
  }
  async listForwards(): Promise<any> {
    return (await this.client.listForwards()).filter(row => row.target === this.connectKey)
  }
  removeForward(local: string, remote: string, onDispatch?: () => void): Promise<void> {
    return removeMapping(this, local, remote, onDispatch)
  }
  async reverse(remote: string, local: string, onDispatch?: () => void): Promise<void> {
    const channel = await this.transport()
    await new ReversePortCommand(channel).execute(remote, local, onDispatch)
  }
  async listReverses(): Promise<any> {
    return (await this.client.listReverses()).filter(row => row.target === this.connectKey)
  }
  removeReverse(remote: string, local: string, onDispatch?: () => void): Promise<void> {
    return removeMapping(this, remote, local, onDispatch)
  }
  createUiDriver(sdkPath?: string, sdkVersion?: string): Promise<UiDriver> {
    return Promise.resolve().then(() => new UiDriver(this, sdkPath, sdkVersion))
  }
  async openHilog(
    { clear, beforeDispatch, signal }: { clear?: boolean; beforeDispatch?: () => void; signal?: AbortSignal } = {},
  ): Promise<Hilog> {
    if (clear) {
      const clearing = await this.shell('hilog -r', beforeDispatch)
      await clearing.readAll()
    }
    const stream = await this.transport(signal)
    const abort = () => stream.socket?.destroy(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    try {
      if (signal?.aborted) abort()
      signal?.throwIfAborted()
      return await new HilogCommand(stream).execute(beforeDispatch)
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  }
}
