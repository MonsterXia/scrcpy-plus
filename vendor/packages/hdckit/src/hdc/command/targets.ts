// SPDX-License-Identifier: MIT
import Command from '../Command'
import Tracker from '../Tracker'
import { requestTargetList } from '../targetList'

export class ListTargetsCommand extends Command<string[]> {
  execute() {
    return requestTargetList(this)
  }
}

// hdckit 0.12.1 bootstrap with the local write-order fix from 247b793.
export class TrackTargetsCommand extends Command<Tracker> {
  async execute() {
    await this.send('alive')
    return new Tracker(this)
  }
}
