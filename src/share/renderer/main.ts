// SPDX-License-Identifier: MIT
import hotkey from 'licia/hotkey'
import { getPlatform, isDev } from '../common/util'

document.body.classList.add(`platform-${getPlatform()}`)

if (isDev()) {
  hotkey.on('f5', () => window.location.reload())
  hotkey.on('f12', () => { void main.toggleDevTools() })
}
