// SPDX-License-Identifier: MIT
import { randomBytes, randomUUID } from 'node:crypto'
import type { ITarget } from '../../../common/types'
import {
  notificationApps,
  notificationDevice,
  type NotificationItem,
  type NotificationStart,
  type NotificationStop,
  type NotificationView,
} from '../../../common/phoneNotifications'
import type { streamAndroidNotifications } from './androidNotificationSocket'

type Session = {
  id: string
  key: string
  attachment: number
  apps: Set<string>
  body: boolean
  code: string
  abort: AbortController
  state: 'connecting' | 'waiting' | 'active'
  items: Map<string, NotificationItem>
  revision: number
  deadline: number
  readerDeadline: number
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validStart(value: Record<string, unknown>): value is NotificationStart {
  return (
    Object.keys(value).length === 6 &&
    value.command === 'start' &&
    typeof value.key === 'string' &&
    value.key.length > 0 &&
    value.key.length <= 256 &&
    Number.isSafeInteger(value.androidAttachment) &&
    typeof value.pairing === 'string' &&
    /^[a-f0-9]{8}$/.test(value.pairing) &&
    typeof value.body === 'boolean' &&
    notificationApps(value.apps)
  )
}

// One visible inbox. Changing device or scope always needs a fresh grant.
// Retain only a reason for the last closed session, never its payload or code.
export class PhoneNotifications {
  private current?: Session
  private stopped?: { id: string; reason: NotificationStop }
  private timer?: NodeJS.Timeout

  constructor(
    private readonly device: (key: string) => ITarget | undefined,
    private readonly stream: typeof streamAndroidNotifications,
    private readonly now = Date.now,
  ) {}

  stop(reason: NotificationStop = 'disconnected') {
    const current = this.current
    if (!current) return
    this.current = undefined
    clearInterval(this.timer)
    current.items.clear()
    current.apps.clear()
    current.code = ''
    this.stopped = { id: current.id, reason }
    current.abort.abort()
  }

  private check(session: Session) {
    if (session !== this.current) return false
    const target = this.device(session.key)
    if (
      !notificationDevice(target) ||
      target.key !== session.key ||
      target.androidAttachment !== session.attachment
    )
      this.stop()
    else if (this.now() >= session.readerDeadline || this.now() >= session.deadline)
      this.stop(session.state === 'connecting' ? 'unavailable' : 'timeout')
    return session === this.current
  }

  request(value: unknown): NotificationView {
    if (!record(value)) return { state: 'invalid' }
    if (validStart(value)) return this.start(value)
    if (
      Object.keys(value).length !== 2 ||
      typeof value.session !== 'string' ||
      (value.command !== 'stop' && value.command !== 'read')
    )
      return { state: 'invalid' }
    const session = this.current
    if (session?.id === value.session && value.command === 'stop') this.stop()
    if (session && session.id === value.session && this.check(session)) {
      session.readerDeadline = this.now() + 5000
      return this.view(session)
    }
    return { state: this.stopped?.id === value.session ? this.stopped.reason : 'disconnected' }
  }

  private view(session: Session): NotificationView {
    if (this.current !== session) return { state: 'disconnected' }
    const { state, id } = session
    return state === 'active'
      ? { state, session: id, items: [...session.items.values()].reverse() }
      : { state, session: id, code: session.code }
  }

  private start(request: NotificationStart): NotificationView {
    this.stop()
    const { key, androidAttachment, pairing, apps, body } = request
    const target = this.device(key)
    if (!notificationDevice(target) || target.key !== key || target.androidAttachment !== androidAttachment)
      return { state: 'unavailable' }
    const code = randomBytes(4).toString('hex')
    const session: Session = {
      id: randomUUID(),
      state: 'connecting',
      key,
      attachment: androidAttachment,
      apps: new Set(apps),
      body,
      code,
      abort: new AbortController(),
      items: new Map(),
      revision: 0,
      deadline: this.now() + 8000,
      readerDeadline: this.now() + 5000,
    }
    this.current = session
    this.timer = setInterval(() => this.check(session), 250)
    this.timer.unref()
    const ended = () => {
      if (this.current === session) this.stop(session.state === 'connecting' ? 'unavailable' : 'disconnected')
    }
    this.stream(
      { key, androidAttachment, pairing },
      { version: 1, code, apps, body },
      session.abort.signal,
      (event) => this.receive(session, event),
      ended,
    ).then(ended, ended)
    return this.view(session)
  }

  private receive(session: Session, value: unknown) {
    if (!this.check(session)) return
    if (!record(value)) return this.stop('invalid')
    const { type, id, app, body } = value
    const fields = Object.keys(value).length
    if (fields === 1) {
      if (type === 'denied' || type === 'permission') return this.stop(type)
      if (type === 'waiting' && session.state === 'connecting') {
        session.state = 'waiting'
        session.deadline = this.now() + 60000
        return
      }
      if (type === 'ready' && session.state === 'waiting') {
        session.state = 'active'
        session.code = ''
        session.deadline = this.now() + 4000
        return
      }
      if (type === 'ping' && session.state === 'active') {
        session.deadline = this.now() + 4000
        return
      }
      return this.stop('invalid')
    }
    if (
      session.state !== 'active' ||
      typeof app !== 'string' ||
      !session.apps.has(app) ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id) ||
      (type !== 'post' && type !== 'remove') ||
      (fields !== 3 &&
        !(fields === 4 && type === 'post' && session.body && typeof body === 'string' && body.length <= 256))
    )
      return this.stop('invalid')
    const key = app + '/' + id
    session.items.delete(key)
    if (type === 'remove') return
    const item: NotificationItem = { app, id, revision: ++session.revision }
    if (session.body && typeof body === 'string') item.body = body.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    session.items.set(key, item)
    if (session.items.size > 50) session.items.delete(session.items.keys().next().value!)
  }
}
