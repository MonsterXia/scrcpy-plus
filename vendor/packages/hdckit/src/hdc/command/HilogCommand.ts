// SPDX-License-Identifier: MIT
import Command from '../Command'
import Hilog from '../Hilog'
import { openShell } from './ShellCommand'

export class HilogCommand extends Command<Hilog> {
  async execute(): Promise<Hilog> {
    await openShell(this, 'hilog -v wrap -v epoch')
    return new Hilog(this)
  }
}
