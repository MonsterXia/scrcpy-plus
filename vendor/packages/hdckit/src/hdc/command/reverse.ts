// SPDX-License-Identifier: MIT
import Command from '../Command'
import { changeMapping, listMappings } from '../portMapping'
import type { IForward } from './forward'

export class ListReversesCommand extends Command<IForward[]> {
  execute(): Promise<any> {
    return listMappings(this, true)
  }
}

export class ReversePortCommand extends Command<void> {
  execute(remote: string, local: string, onDispatch?: () => void): Promise<void> {
    return changeMapping(this, 'rport', remote, local, onDispatch)
  }
}
