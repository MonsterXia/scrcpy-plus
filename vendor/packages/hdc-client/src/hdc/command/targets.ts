// SPDX-License-Identifier: MIT
import Command from '../Command'
import Tracker, { type BeginTargetPoll } from '../Tracker'
import { requestTargetList } from '../targetList'

export class ListTargetsCommand extends Command<string[]> {
  execute() {
    return requestTargetList(this)
  }
}

export class TrackTargetsCommand extends Command<Tracker> {
  execute(beginPoll?: BeginTargetPoll) {
    return Tracker.start(this, beginPoll)
  }
}
