// SPDX-License-Identifier: MIT
import type { IpcMainInvokeEvent } from 'electron'
import type { MirrorMediaSource } from '../lib/devices/deviceFiles'
import { nativeMirrors } from './nativeMirror'
import { isCaptureDocument, reportSource as harmonySource } from './screencast'

// Reuse the live document and backend checks for both detached and merged
// views. Never infer the destination from focus, tile order or a device name.
export function mirrorMediaSource(event: IpcMainInvokeEvent): MirrorMediaSource | undefined {
  const { target, backend, connected, guiSignal } = isCaptureDocument(event.sender)
    ? harmonySource(event) : nativeMirrors.reportSource(event)
  if (!connected() || guiSignal?.aborted) return
  if (target.platform === 'harmony' && target.connectionGeneration) {
    return { target, generation: target.connectionGeneration, current: connected, guiSignal }
  }
  if (target.platform !== 'android' || target.transport !== 'usb' || !target.androidAttachment ||
      !backend || !('fileGeneration' in backend)) return
  const generation = backend.fileGeneration
  if (!generation) return
  return { target, generation, current: () => connected() && backend.fileGeneration === generation, guiSignal }
}
