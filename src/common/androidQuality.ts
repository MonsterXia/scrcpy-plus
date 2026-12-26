export const androidPresets = {
  default: { maxSize: 1920, maxFps: 60, videoBitRate: 8_000_000 },
  smooth: { maxSize: 1280, maxFps: 30, videoBitRate: 4_000_000 },
  detail: { maxSize: 2560, maxFps: 60, videoBitRate: 16_000_000 },
} as const

export type AndroidPreset = keyof typeof androidPresets
export interface AndroidQuality {
  requested: AndroidPreset
  working?: AndroidPreset
  failure?: 'timeout' | 'startup'
}
