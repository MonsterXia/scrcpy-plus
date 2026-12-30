// SPDX-License-Identifier: MIT
import { randomBytes } from 'node:crypto'
import { phonePlatforms, type PhonePlatform } from '../../common/automation/phone'
import { AutomationFault, invalid } from '../../common/automation/protocol'

export interface ReviewPair {
  clientId: string
  nonce: string
  platforms: PhonePlatform[]
  expiresAt: number
  timer: NodeJS.Timeout
}

export function parseField(value: unknown): unknown {
  if (typeof value !== 'string') invalid()
  try { return JSON.parse(value) } catch { invalid() }
}

export function parseConnection(params: Record<string, unknown>, clientId: string) {
  const { nonce } = params
  const platforms = parseField(params.platforms)
  if (!clientId || typeof nonce !== 'string' || !Array.isArray(platforms) || !platforms.length ||
      !platforms.every(p => phonePlatforms.includes(p)) || new Set(platforms).size !== platforms.length) invalid()
  return { clientId, nonce, platforms: platforms as PhonePlatform[] }
}

// Each desktop feature owns a separate instance. The visible code only
// selects a recipient. It is never a credential for reading evidence.
export class ReviewPairs {
  private entries = new Map<string, ReviewPair>()

  constructor(private revoked: (pair: ReviewPair) => void) {}

  get(code: string) {
    return this.entries.get(code)
  }

  remove(pair: ReviewPair) {
    clearTimeout(pair.timer)
    for (const [code, entry] of this.entries) if (entry === pair) this.entries.delete(code)
    this.revoked(pair)
  }

  reset() {
    for (const pair of this.entries.values()) this.remove(pair)
  }

  cancel(clientId: string, nonce: string) {
    for (const pair of this.entries.values()) {
      if (pair.clientId === clientId && pair.nonce === nonce) {
        this.remove(pair)
        return true
      }
    }
    return false
  }

  create(connection: ReturnType<typeof parseConnection>) {
    for (const pair of this.entries.values()) {
      if (pair.expiresAt <= Date.now() || (pair.clientId === connection.clientId && pair.nonce === connection.nonce))
        this.remove(pair)
    }
    if (this.entries.size >= 8) throw new AutomationFault('BUSY', 'Too many pending reviews')
    const lifetime = 10 * 60_000
    const expiresAt = Date.now() + lifetime
    let code: string
    do { code = randomBytes(6).toString('hex') } while (this.entries.has(code))
    const pair: ReviewPair = {
      ...connection, expiresAt, timer: setTimeout(() => this.remove(pair), lifetime).unref(),
    }
    this.entries.set(code, pair)
    return { code, expiresAt }
  }
}
