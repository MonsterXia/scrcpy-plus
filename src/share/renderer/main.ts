// SPDX-License-Identifier: MIT
import hotkey from '@scrcpy-plus/utilities/hotkey'
import { getPlatform, isDev } from '../common/util'

document.body.classList.add(`platform-${getPlatform()}`)

if (isDev()) {
  hotkey.on('f5', () => window.location.reload())
  hotkey.on('f12', () => { void main.toggleDevTools() })
}
