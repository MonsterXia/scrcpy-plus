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
