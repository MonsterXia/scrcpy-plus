// SPDX-License-Identifier: MIT
export type SoundState = 'off' | 'starting' | 'playing' | 'quiet' | 'unsupported' | 'unavailable' | 'interrupted'
export type IpcAndroidAudio = (enabled: boolean) => Promise<void>
export type IpcAndroidAudioAck = (sequence: number) => Promise<void>
export interface AndroidPlaybackPreferences {
  volume: number
  muted: boolean
}
export const defaultPlayback: AndroidPlaybackPreferences = { volume: 100, muted: false }
// Omit to read, pass null to reset this mirror's device. A null result means session-only playback.
export type IpcAndroidPlaybackPreferences = (next?: AndroidPlaybackPreferences | null) => Promise<AndroidPlaybackPreferences | null>
export interface DeviceSoundPacket {
  data: Uint8Array
  timestamp: number
}
