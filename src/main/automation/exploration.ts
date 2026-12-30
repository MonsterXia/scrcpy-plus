// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import {
  destinations,
  links,
  shop,
  type AndroidShop,
  type Page,
  type ExploreReport,
  type ExploreView,
  type StopReason,
} from '../../common/automation/exploration'
import {
  AutomationFault,
  invalid,
  isRecord,
  transportOperations,
  validateParameters,
} from '../../common/automation/protocol'
import { parseConnection, ReviewPairs, type ReviewPair } from './reviewPairs'
import type { openAndroidShop } from './androidExploration'

type AndroidApp = Awaited<ReturnType<typeof openAndroidShop>>

function androidTarget(value: unknown): AndroidShop {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 3 ||
    typeof value.key !== 'string' ||
    !value.key.startsWith('android:') ||
    value.key.length > 1024 ||
    typeof value.androidAttachment !== 'number' ||
    !Number.isSafeInteger(value.androidAttachment) ||
    value.androidAttachment < 1 ||
    typeof value.packageName !== 'string' ||
    value.packageName.length > 180 ||
    !/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(value.packageName)
  )
    invalid()
  return { key: value.key, androidAttachment: value.androidAttachment, packageName: value.packageName }
}

interface Lease {
  pair: ReviewPair
  id: string
  ticket: string
  deadline: number
  timer: NodeJS.Timeout
  proposal?: string
  delivery?: string
  receiptDue?: number
  android?: AndroidShop
  backend?: AndroidApp
  sending?: boolean
  abort: AbortController
}

function denied(): never {
  throw new AutomationFault('UNAUTHORIZED', 'No matching sample shop authorization')
}
function fields(value: Record<string, unknown>, ...allowed: string[]) {
  if (Object.keys(value).some((key) => key !== 'command' && !allowed.includes(key))) invalid()
}

// Only the desktop can dispatch. A client proposes one menu link at a time.
// Device and package identifiers stay on the desktop, outside the MCP report.
export class Exploration {
  private lease?: Lease
  private report?: ExploreReport
  private owner?: { clientId: string; nonce: string }
  private pairs = new ReviewPairs((pair) => {
    if (this.lease?.pair === pair) this.end('time')
  })

  constructor(
    private permitted: () => boolean,
    private visible: () => boolean,
    private android?: {
      enabled: () => boolean
      open: (target: AndroidShop, signal: AbortSignal) => Promise<AndroidApp>
    },
  ) {}

  private end(reason: StopReason) {
    const lease = this.lease
    if (!lease) return
    this.lease = undefined
    clearTimeout(lease.timer)
    const report = this.report!
    delete report.pending
    delete report.checking
    report.reason = lease.delivery || lease.sending ? 'receipt' : reason
    lease.abort.abort()
    void lease.backend?.release().catch(() => {})
    this.pairs.remove(lease.pair)
  }

  reset(reason: 'permission' | 'foreground') {
    this.end(reason)
    this.pairs.reset()
  }

  private check() {
    const lease = this.lease
    if (!lease) return
    if (!this.permitted() || (lease.android && !this.android?.enabled())) this.end('permission')
    else if (lease.backend && !lease.backend.live()) this.end('foreground')
    else if (!this.visible()) this.end('foreground')
    else if (Date.now() >= this.report!.expiresAt || performance.now() >= lease.deadline) this.end('time')
    else if (lease.receiptDue && performance.now() >= lease.receiptDue) this.end('receipt')
    return this.lease
  }

  private grant(value: Record<string, unknown>) {
    fields(value, 'code', 'device', 'app', 'allow', 'steps', 'seconds', 'android')
    const { code, device, app, allow, steps, seconds } = value
    const android = value.android === undefined ? undefined : androidTarget(value.android)
    if (
      device !== (android ? 'android-usb' : shop.device) ||
      app !== (android ? 'test-app' : shop.app) ||
      typeof code !== 'string' ||
      !Array.isArray(allow) ||
      !allow.includes('catalog') ||
      !allow.every((page) => destinations.includes(page)) ||
      new Set(allow).size !== allow.length ||
      typeof steps !== 'number' ||
      !Number.isInteger(steps) ||
      steps < 1 ||
      steps > 20 ||
      typeof seconds !== 'number' ||
      !Number.isInteger(seconds) ||
      seconds < 10 ||
      seconds > 300
    )
      invalid()
    const pair = this.pairs.get(code)
    if (!pair || this.lease || !this.permitted() || !this.visible()) denied()
    if (android && (!pair.platforms.includes('android') || !this.android?.enabled())) denied()
    const expiresAt = Math.min(Date.now() + seconds * 1000, pair.expiresAt)
    const delay = expiresAt - Date.now()
    if (delay <= 0) denied()
    this.report = {
      device: android ? 'android-usb' : shop.device,
      app: android ? 'test-app' : shop.app,
      allow: [...allow],
      steps,
      seconds,
      page: 'home',
      path: [],
      expiresAt,
    }
    this.owner = { clientId: pair.clientId, nonce: pair.nonce }
    this.lease = {
      id: randomUUID(),
      android,
      abort: new AbortController(),
      pair,
      ticket: randomUUID(),
      deadline: performance.now() + delay,
      timer: setTimeout(() => this.end('time'), delay).unref(),
    }
    if (android) {
      this.report.checking = true
      void this.connect(this.lease, android)
    }
  }

  private async connect(lease: Lease, target: AndroidShop) {
    try {
      const backend = await this.android!.open(target, lease.abort.signal)
      if (this.check() !== lease) return await backend.release()
      lease.backend = backend
      delete this.report!.checking
    } catch {
      if (this.lease === lease) this.end('unavailable')
    }
  }

  private commit(lease: Lease, target: Page) {
    const report = this.report!
    report.path.push({ from: report.page, to: target })
    report.page = target
    delete report.pending
    delete report.checking
    if (report.path.length >= report.steps) this.end('steps')
    else {
      lease.ticket = randomUUID()
      clearTimeout(lease.timer)
      lease.timer = setTimeout(() => this.end('time'), lease.deadline - performance.now()).unref()
    }
  }

  private async visit(lease: Lease, from: Page, to: Page) {
    try {
      await lease.backend!.visit(from, to, () => {
        if (this.check() !== lease || lease.sending) denied()
        lease.sending = true
      })
      if (this.check() !== lease) return
      if (!lease.sending) return this.end('receipt')
      delete lease.sending
      this.commit(lease, to)
    } catch {
      if (this.lease === lease) this.end('foreground')
    }
  }

  private view(): ExploreView | undefined {
    const lease = this.check()
    if (!this.report) return
    return {
      ...structuredClone(this.report),
      id: lease?.id ?? '',
      android: lease?.android,
      proposal: lease?.proposal,
      delivery: lease?.delivery,
    }
  }

  desktop(value: unknown) {
    if (!isRecord(value)) invalid()
    const lease = this.check()
    if (value.command === 'grant') this.grant(value)
    else if (value.command === 'status') fields(value)
    else if (value.command === 'leave') {
      fields(value)
      this.end('foreground')
    } else {
      if (!lease || lease.id !== value.id) denied()
      const report = this.report!
      if (value.command === 'takeover') {
        fields(value, 'id')
        this.end('manual')
      } else if (value.command === 'approve') {
        fields(value, 'id', 'proposal', 'from', 'to')
        const target = report.pending
        if (
          !target ||
          !lease.proposal ||
          lease.proposal !== value.proposal ||
          value.from !== report.page ||
          value.to !== target ||
          !report.allow.includes(target) ||
          !links[report.page].includes(target)
        )
          this.end('target')
        else if (lease.android) {
          delete lease.proposal
          report.checking = true
          void this.visit(lease, report.page, target)
        } else {
          // Consume the one-time approval before returning a delivery to the
          // foreground shop. No next ticket until its new page is acknowledged.
          delete lease.proposal
          lease.delivery = randomUUID()
          lease.receiptDue = performance.now() + 3000
          clearTimeout(lease.timer)
          lease.timer = setTimeout(
            () => this.end('receipt'),
            Math.min(3000, lease.deadline - performance.now()),
          ).unref()
        }
      } else if (value.command === 'receipt') {
        fields(value, 'id', 'delivery', 'page')
        if (
          !lease.delivery ||
          lease.delivery !== value.delivery ||
          !report.pending ||
          value.page !== report.pending
        )
          this.end('receipt')
        else {
          clearTimeout(lease.timer)
          delete lease.delivery
          delete lease.receiptDue
          this.commit(lease, report.pending)
        }
      } else invalid()
    }
    return this.view()
  }

  client(value: Record<string, unknown>, clientId: string) {
    validateParameters(transportOperations['workflow.explore'], value)
    const connection = parseConnection(value, clientId)
    const { command, action, ticket } = value
    if (command !== 'step' && (action !== undefined || ticket !== undefined)) invalid()
    const lease = this.check()
    if (command === 'pair') {
      if (!this.permitted() || !this.visible()) denied()
      if (lease && lease.pair.clientId === clientId && lease.pair.nonce === connection.nonce)
        throw new AutomationFault('BUSY', 'Stop the active exploration first')
      return this.pairs.create(connection)
    }
    const ownsReport = this.owner?.clientId === clientId && this.owner.nonce === connection.nonce
    if (command === 'stop' && (!lease || !ownsReport) && this.pairs.cancel(clientId, connection.nonce))
      return { cancelled: true }
    if (!ownsReport) denied()
    const report = this.report!
    if (command === 'stop') this.end('client')
    if (command === 'step') {
      if (!lease) denied()
      const target = destinations.find((page) => page === action)
      if (
        report.checking ||
        report.pending ||
        ticket !== lease.ticket ||
        !target ||
        !report.allow.includes(target) ||
        !links[report.page].includes(target)
      )
        this.end('target')
      else {
        report.pending = target
        lease.proposal = randomUUID()
      }
    }
    const result = structuredClone(report)
    if (!this.lease || report.pending || report.checking) return result
    return {
      ...result,
      ticket: this.lease.ticket,
      choices: links[report.page].filter((page) => report.allow.includes(page)),
    }
  }
}
