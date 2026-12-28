// SPDX-License-Identifier: MIT
export interface HarmonyProcessTarget {
  generation: number
  pid: number
  name: string
  bundle: string
}

export type HarmonyProcessSample =
  | { state: 'ok'; start: string; uid: string; rssKiB: number }
  | { state: 'denied' | 'unavailable' | 'gone' | 'changed' }

export type IpcHarmonyProcessSample = (
  key: string, request: string, target?: HarmonyProcessTarget,
) => Promise<HarmonyProcessSample>
