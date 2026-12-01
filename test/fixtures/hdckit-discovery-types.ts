// SPDX-License-Identifier: MIT
import Hdc, { Client, UiDriver } from 'hdckit'
import Tracker from 'hdckit/dist/hdc/Tracker'
import { readTargets } from 'hdckit/dist/hdc/util'
import { ListTargetsCommand, TrackTargetsCommand } from 'hdckit/dist/hdc/command/targets'
import { getTargetParameters } from '../../src/main/lib/hdc/parameters'

// Type-check against the generated declarations after build:vendor.
declare const list: ListTargetsCommand, watch: TrackTargetsCommand
const client: Client = Hdc.createClient()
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
