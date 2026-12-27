// SPDX-License-Identifier: MIT
import detectOs from '@scrcpy-plus/utilities/detectOs'

export function isDev(): boolean {
  return import.meta.env.MODE === 'development'
}

export function getPlatform(): string {
  const system = detectOs()
  return system === 'os x' ? 'mac' : system
}
