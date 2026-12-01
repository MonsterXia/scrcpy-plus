// SPDX-License-Identifier: MIT
import detectOs from 'licia/detectOs.js'

export function platform() {
  const name = detectOs()
  return name === 'os x' ? 'mac' : name
}
