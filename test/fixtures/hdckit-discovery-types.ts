// SPDX-License-Identifier: MIT
import Hdc, { Client, UiDriver } from 'hdckit'
import Tracker from 'hdckit/dist/hdc/Tracker'
import type { ClientOptions, Parameters } from 'hdckit/dist/types'
import type { IForward } from 'hdckit/dist/hdc/command/forward'
import { readTargets } from 'hdckit/dist/hdc/util'
import { ListTargetsCommand, TrackTargetsCommand } from 'hdckit/dist/hdc/command/targets'
import { getTargetParameters } from '../../src/main/lib/hdc/parameters'
import Connection from 'hdckit/dist/hdc/Connection'
import Command from 'hdckit/dist/hdc/Command'
import ChannelHandShake from 'hdckit/dist/hdc/ChannelHandShake'
import ShellCommand from 'hdckit/dist/hdc/command/ShellCommand'
import GetParametersCommand from 'hdckit/dist/hdc/command/GetParametersCommand'
import Target from 'hdckit/dist/hdc/Target'
import ExecCommand from 'hdckit/dist/hdc/ExecCommand'
import { FileSendCommand } from 'hdckit/dist/hdc/command/file'
import { InstallCommand } from 'hdckit/dist/hdc/command/install'
import Hilog from 'hdckit/dist/hdc/Hilog'
import { HilogCommand } from 'hdckit/dist/hdc/command/HilogCommand'

// Type-check against the generated declarations after build:vendor.
declare const list: ListTargetsCommand, watch: TrackTargetsCommand
const client: Client = Hdc.createClient()
const endpoint: ClientOptions = client.options
const mappings: Promise<IForward[]>[] = [client.listForwards(), client.listReverses()]
type IsAny<T> = 0 extends (1 & T) ? true : false
const typedMappings: IsAny<Awaited<ReturnType<Client['listForwards']>>> = false
const namedValues: Parameters = { model: 'device' }
const key: string = readTargets('usb')[0]
const lists: Promise<string[]>[] = [client.listTargets(), list.execute()]
const trackers: Promise<Tracker>[] = [client.trackTargets(), watch.execute()]
const target = client.getTarget(key)
const driver: Promise<UiDriver> = target.createUiDriver()
const parameters: Promise<Record<string, string>> = getTargetParameters(target)
trackers[0].then(tracker => {
  tracker.on('remove', (key: string) => key)
  tracker.end()
})

declare const channel: Connection, command: Command<string>
const rawShell: Promise<Connection> = new ShellCommand(channel).execute('echo sample')
const readers: Promise<Hilog>[] = [target.openHilog({ clear: true }), new HilogCommand(channel).execute()]
class MockExec extends ExecCommand<void> {
  async run(args: string[]) { return { stdout: args.join(' ') } }
  async execute() {}
}
const nativeWrites: Promise<void>[] = [
  new FileSendCommand('A').execute('a', 'b'), new InstallCommand('A').execute('local.hap'),
]
const typedShellCommand: IsAny<Awaited<ReturnType<ShellCommand['execute']>>> = false
const typedTargetShell: IsAny<Awaited<ReturnType<typeof target.shell>>> = false
const targetMappings: Promise<IForward[]>[] = [target.listForwards(), target.listReverses()]
// Keep the broad return type of the original Target deep import.
class AnnotatedTarget extends Target {
  probing = 'local'
  probe(): string { return this.probing }
  removeMapping(): string { return 'local metadata' }
  async listForwards(): Promise<{ ports: IForward[] }> {
    return { ports: await super.listForwards() }
  }
}
const deviceParams: Promise<Parameters> = new GetParametersCommand(channel).execute()
const connected: Promise<Connection> = channel.connect('usb')
const bytes: Promise<Buffer>[] = [channel.readBytes(12), channel.readValue(), channel.readAll()]
const sent: Promise<void> = command.send('list targets')
const greeting: Buffer = new ChannelHandShake().serialize()

class Writer extends Connection {
  async write(data: Buffer): Promise<void> {
    await super.write(data)
  }
}
