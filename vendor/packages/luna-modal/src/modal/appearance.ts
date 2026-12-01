// SPDX-License-Identifier: MIT
import detectOs from 'licia/detectOs.js'

export function platformClass() {
  const os = detectOs()
  return 'luna-modal-platform-' + (os === 'os x' ? 'mac' : os)
}
