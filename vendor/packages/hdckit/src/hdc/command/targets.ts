// SPDX-License-Identifier: MIT
import Command from '../Command'
import Tracker from '../Tracker'
import { requestTargetList } from '../targetList'

export class ListTargetsCommand extends Command<string[]> {
  execute() {
    return requestTargetList(this)
  }
}

export class TrackTargetsCommand extends Command<Tracker> {
  execute() {
    return Tracker.start(this)
  }
}
