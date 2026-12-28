// SPDX-License-Identifier: MIT
import type { ITarget } from 'common/types'
import type { HarmonyProcessSample, HarmonyProcessTarget } from 'common/harmonyPerformance'
import type { ToolDocument } from './toolDocument'
import { readHarmonyProcess } from './processPerformance'

export function createHarmonyProcessSampler(find: (key: string) => ITarget | undefined) {
  // The workspace has one process selection. An old cancel must never retire a new read.
  let pending: { owner: ToolDocument; key: string; request: string; controller: AbortController } | undefined
  return async (owner: ToolDocument, key: string, request: string,
    target?: HarmonyProcessTarget): Promise<HarmonyProcessSample> => {
    if (owner.signal.aborted || typeof key !== 'string' || !key ||
        typeof request !== 'string' || !request || request.length > 128) return { state: 'unavailable' }
    if (target === undefined) {
      if (pending?.owner === owner && pending.key === key && pending.request === request) pending.controller.abort()
      return { state: 'unavailable' }
    }
    if (!target || !Number.isSafeInteger(target.generation)) return { state: 'unavailable' }
    const current = () => {
      const device = find(key)
      return device?.platform === 'harmony' && device.state === 'ready' && !device.ambiguousIdentity && !device.transientIdentity &&
        device.key === key && device.connectionGeneration === target.generation
    }
    if (!current()) return { state: 'changed' }
    pending?.controller.abort()
    const controller = new AbortController()
    pending = { owner, key, request, controller }
    const signal = AbortSignal.any([owner.signal, controller.signal, AbortSignal.timeout(8000)])
    try {
      const sample = await readHarmonyProcess(key, target, signal)
      if (signal.aborted) return { state: 'unavailable' }
      return current() ? sample : { state: 'changed' }
    } finally {
      if (pending?.controller === controller) pending = undefined
    }
  }
}
