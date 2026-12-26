// SPDX-License-Identifier: MIT
export type RecordingEnd = 'stop' | 'changed' | 'disconnected' | 'closed' | 'write' | 'exists' | 'invalid'
export type RecordingStatus =
  | { phase: 'idle' | 'choosing' | 'waiting' | 'saving' }
  | { phase: 'recording'; started: number }
  | { phase: 'finished'; reason: RecordingEnd; file?: string; duration: number }
export type IpcAndroidRecording = (action: 'start' | 'stop') => Promise<void>
