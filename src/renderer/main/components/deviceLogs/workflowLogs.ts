// SPDX-License-Identifier: MIT
import { observable, runInAction } from 'mobx'
import type { DeviceLogStreamId, ITarget } from 'common/types'

// Only an already open, unpaused viewer may offer its current stream. A new
// stream (even for the same device) must receive a fresh opt-in.
export interface WorkflowLog {
  id: DeviceLogStreamId
  device: string
  generation?: number
  attachment?: number
}
const offered = observable.box<WorkflowLog | undefined>(undefined, { deep: false })
const running = observable.box<WorkflowLog | undefined>(undefined, { deep: false })

export function offerWorkflowLog(log: WorkflowLog) {
  runInAction(() => offered.set(log))
  return () => runInAction(() => {
    if (offered.get() === log) offered.set(undefined)
    if (running.get() === log) running.set(undefined)
  })
}

export function workflowLogFor(targets: ITarget[]) {
  const log = offered.get()
  return log && targets.some(target => target.key === log.device &&
    target.connectionGeneration === log.generation && target.androidAttachment === log.attachment) ? log : undefined
}

export function receiveDuringRun(log: WorkflowLog | undefined, devices: string[]) {
  if (!log || offered.get() !== log || !devices.includes(log.device)) return
  runInAction(() => running.set(log))
  return () => runInAction(() => {
    if (running.get() === log) running.set(undefined)
  })
}

export function receivingDuringRun(id: DeviceLogStreamId) {
  return running.get()?.id === id
}
