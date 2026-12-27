// SPDX-License-Identifier: MIT
import detectOs from '@scrcpy-plus/utilities/detectOs.js'

export function platform() {
  const name = detectOs()
  return name === 'os x' ? 'mac' : name
}
