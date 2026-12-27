// SPDX-License-Identifier: MIT
import detectOs from '@scrcpy-plus/utilities/detectOs.js'

export function platformClass() {
  const os = detectOs()
  return 'ui-toolbar-platform-' + (os === 'os x' ? 'mac' : os)
}
