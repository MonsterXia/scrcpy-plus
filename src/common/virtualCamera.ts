// SPDX-License-Identifier: MIT
export const cameraWidth = 640
export const cameraHeight = 360
export const cameraBytes = cameraWidth * cameraHeight * 4
export const cameraFps = 15

export type CameraError = 'missing' | 'unsupported' | 'busy' | 'denied' | 'failed'
export interface CameraStatus {
  state: 'idle' | 'starting' | 'active' | 'stopping' | 'disconnected' | CameraError
  key?: string
  id?: string
}
export type CameraRequest = { command: 'status' | 'stop' } | { command: 'start'; key: string; id: string }
export type IpcVirtualCamera = (request: CameraRequest) => Promise<CameraStatus>
