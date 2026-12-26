// SPDX-License-Identifier: MIT
export type SoundState = 'off' | 'starting' | 'playing' | 'quiet' | 'unsupported' | 'unavailable' | 'interrupted'
export type IpcAndroidAudio = (enabled: boolean) => Promise<void>
export type IpcAndroidAudioAck = (sequence: number) => Promise<void>
export interface DeviceSoundPacket {
  data: Uint8Array
  timestamp: number
}
