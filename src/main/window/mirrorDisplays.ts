// SPDX-License-Identifier: MIT
import { screen } from 'electron'
import { getWindowStore } from 'share/main/lib/store'
import { mirrorsIn } from 'share/main/lib/window'
import { registerHarmonyToolHandler } from '../lib/hdc/toolDocument'
import { createDisplayAssignments } from './displayAssignments'

export function initMirrorDisplays() {
  const displays = createDisplayAssignments(screen, mirrorsIn, getWindowStore())
  registerHarmonyToolHandler('mirrorDisplays', displays.request)
  return displays.watch
}
