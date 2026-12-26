// SPDX-License-Identifier: MIT
export type RecordingEnd = 'stop' | 'changed' | 'disconnected' | 'closed' | 'write' | 'exists' | 'invalid'
export type RecordingAudio = 'device' | 'lost' | 'silent'
export type RecordingStatus = (
  | { phase: 'idle' | 'choosing' | 'waiting' | 'saving' }
  | { phase: 'recording'; started: number }
  | { phase: 'finished'; reason: RecordingEnd; file?: string; duration: number }) & { audio?: RecordingAudio }
export type IpcAndroidRecording = (action: 'start' | 'stop', deviceAudio?: boolean) => Promise<void>
