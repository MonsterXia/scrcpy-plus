// SPDX-License-Identifier: MIT
import { observable, runInAction } from 'mobx'
import type { LogException } from 'common/logExceptions'
import type { ITarget } from 'common/types'
import { connectionKey } from '../application/appSearch'

type Counts = Readonly<{ state: 'ready' } & Record<LogException['kind'], number>>
type Evidence = Counts | { state: 'empty' } | { state: 'released' }

// Only the open exception index owns this snapshot. Never keep a reference
// to the viewer, its rows, or its parsed traces in the shared observable.
const current = observable.box<{ source: string; counts: Counts } | null | undefined>(undefined, { deep: false })

export function logSource(device: ITarget | null | undefined) {
  if (!device || device.platform === 'ios' || device.ambiguousIdentity ||
      (device.state && device.state !== 'ready')) return
  const generation = device.androidAttachment ?? device.connectionGeneration
  if (generation && Number.isSafeInteger(generation) && generation > 0) return connectionKey(device)
}

export function offerLogEvidence(source: string, traces: readonly Pick<LogException, 'kind'>[]) {
  const totals = { crash: 0, stack: 0, partial: 0 }
  for (const { kind } of traces) totals[kind]++
  const snapshot = { source, counts: Object.freeze({ state: 'ready' as const, ...totals }) }
  runInAction(() => current.set(snapshot))
  return () => runInAction(() => {
    if (current.get() === snapshot) current.set(null)
  })
}

export function logEvidence(device: ITarget | null | undefined): Evidence {
  const snapshot = current.get()
  if (snapshot === undefined) return { state: 'empty' }
  if (!snapshot || snapshot.source !== logSource(device)) return { state: 'released' }
  return snapshot.counts
}
