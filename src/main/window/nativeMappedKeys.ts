// SPDX-License-Identifier: MIT
import type { MirrorDisplay, NativeMirrorInput } from 'common/types'
import type { AutomationWindowObserver } from '../automation/windowHooks'
import type { AndroidMirror } from '../lib/devices/android'
import type { IosMirror } from '../lib/devices/ios'
import { androidMappingApp } from '../lib/devices/androidMappedKeys'
import { DisplayChangedBeforeInput } from '../lib/devices/media'
import type { MappedApp, MappedTarget } from './mappedKeys'

type Device = { android: AndroidMirror; ios?: never } | { ios: IosMirror; android?: never }
type Press = { x: number; y: number; app: MappedApp; signal: AbortSignal }

export function nativeKeyTarget(device: Device, display: MirrorDisplay, current: () => boolean,
  observer?: AutomationWindowObserver): MappedTarget {
  const { android, ios } = device
  let app: MappedApp | undefined
  let held: Press | undefined
  const foreground = async (signal: AbortSignal) => {
    if (!current()) throw new DisplayChangedBeforeInput('Mirror changed')
    const next = android
      ? await androidMappingApp(await android.mappedAdb(signal), signal)
      : await ios.mappedForeground(signal)
    if (!current() || (app && (app.id !== next.id || app.name !== next.name)))
      throw new DisplayChangedBeforeInput('Application changed')
    app ??= next
    return next
  }
  return {
    liveTouch: !!android, current, foreground,
    // Do not reserve the IPC gate while an older pointer still needs its up.
    busy: () => android ? android.busyForQuality : ios.busyForMapping,
    async down({ x, y }, signal, check) {
      if (!app || held || android?.touching) throw new DisplayChangedBeforeInput('Gesture unavailable')
      const press = { x, y, app, signal }
      const input: NativeMirrorInput = { type: 'touch', action: 'down', x, y, display }
      const run = async (checkPresentation?: () => void) => {
        const verify = () => { check(); checkPresentation?.() }
        try {
          verify()
          // Mark ownership at dispatch, even if the device reply is lost.
          const accept = () => { verify(); held = press }
          if (android) {
            await android.input(input, display, signal, accept, async () => {
              await foreground(signal)
              verify()
            })
          } else {
            await ios.input(input, display, accept, current, { app: press.app, signal })
          }
          if (!held) throw new DisplayChangedBeforeInput('Press rejected')
        } catch (error) {
          if (!held) throw new DisplayChangedBeforeInput('Mapped touch rejected before dispatch', { cause: error })
          throw error
        }
      }
      if (observer) await observer.input('down', run)
      else await run()
    },
    async release(cancel, check, elapsedMs) {
      const press = held
      if (!press) return
      const { x, y, signal } = press
      let accepted = false
      const run = async () => {
        if (android) {
          // Like a pointer release, this must reach the original socket even
          // after rotation. The backend uses its original contact coordinates.
          await android.input({ type: 'touch', action: 'up', x, y }, undefined)
          accepted = true
        } else {
          const active = () => {
            try { check(); return true } catch { return false }
          }
          const action = cancel || !active() ? 'cancel' : 'up'
          await ios.input({ type: 'touch', action, x, y, display }, display, () => { accepted = true }, active,
            { app: press.app, signal, ...(action === 'up' ? { elapsedMs } : {}) })
        }
      }
      try {
        if (observer) await observer.input('up', run)
        else await run()
        if (!cancel && !accepted) throw new DisplayChangedBeforeInput('Release cancelled')
      } finally { held = undefined }
    },
  }
}
