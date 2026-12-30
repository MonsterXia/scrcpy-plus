// SPDX-License-Identifier: MIT
import type { ITarget } from './types'

export type NotificationTarget = { key: string; androidAttachment: number; pairing: string }
export type NotificationStart = NotificationTarget & { command: 'start'; apps: string[]; body: boolean }
export type NotificationRequest = NotificationStart | { command: 'read' | 'stop'; session: string }
export type NotificationItem = { id: string; app: string; body?: string; revision: number }
export type NotificationStop =
  | 'unavailable'
  | 'permission'
  | 'denied'
  | 'disconnected'
  | 'timeout'
  | 'invalid'
export type NotificationView =
  | { state: 'connecting' | 'waiting'; session: string; code: string }
  | { state: 'active'; session: string; items: NotificationItem[] }
  | { state: NotificationStop }
export type IpcPhoneNotifications = (request: NotificationRequest) => NotificationView

export function notificationDevice(target?: ITarget): target is ITarget & { androidAttachment: number } {
  return (
    !!target &&
    target.platform === 'android' &&
    target.transport === 'usb' &&
    target.state === 'ready' &&
    !target.ambiguousIdentity &&
    !target.transientIdentity &&
    Number.isSafeInteger(target.androidAttachment) &&
    (target.androidAttachment ?? 0) > 0
  )
}

export function notificationApps(apps: unknown): apps is string[] {
  return (
    Array.isArray(apps) &&
    apps.length >= 1 &&
    apps.length <= 8 &&
    new Set(apps).size === apps.length &&
    Array.from(apps).every(
      (app) =>
        typeof app === 'string' &&
        app.length <= 255 &&
        /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(app),
    )
  )
}
