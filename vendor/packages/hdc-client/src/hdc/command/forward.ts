// SPDX-License-Identifier: MIT
import Command from '../Command'
import { changeMapping, listMappings, type ForwardAcknowledgement } from '../portMapping'

export interface IForward {
  target: string
  local: string
  remote: string
}

export class ListForwardsCommand extends Command<IForward[]> {
  execute(): Promise<any> {
    return listMappings(this, false)
  }
}

export class ForwardPortCommand extends Command<void> {
  execute(local: string, remote: string, onDispatch?: () => void, acknowledgement?: ForwardAcknowledgement): Promise<void> {
    return changeMapping(this, 'fport', local, remote, onDispatch, acknowledgement)
  }
}

export class RemoveForwardPortCommand extends Command<void> {
  execute(source: string, destination: string, onDispatch?: () => void): Promise<void> {
    return changeMapping(this, 'fport rm', source, destination, onDispatch)
  }
}
