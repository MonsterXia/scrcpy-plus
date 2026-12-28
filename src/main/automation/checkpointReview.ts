// SPDX-License-Identifier: MIT
import { randomBytes, randomUUID } from 'node:crypto'
import { PNG } from 'pngjs'
import {
  checkLength, checkLimit, maskLimit, reviewPixelLimit, validMask, type ReviewFinding, type ReviewFrame,
} from '../../common/automation/checkpointReview'
import type { WorkflowCheckpoint } from '../../common/automation/desktopWorkflow'
import { phonePlatforms, type PhonePlatform } from '../../common/automation/phone'
import { AutomationFault, invalid, isRecord, MAX_IMAGE_BYTES, transportOperations, validateParameters } from '../../common/automation/protocol'
import { parseFindings } from '../../common/automation/reviewFindings'

type Params = Record<string, unknown>
interface Pair {
  clientId: string
  nonce: string
  platforms: PhonePlatform[]
  expiresAt: number
  timer: NodeJS.Timeout
}
interface Preview {
  pair: Pair
  runId: number
  id: string
  checks: string[]
  frames: ReviewFrame[]
  shared: boolean
  read: Set<number>
  findings?: ReviewFinding[]
}

function unavailable(): never {
  throw new AutomationFault('NOT_FOUND', 'No active review for this connection')
}

function parse(value: unknown): unknown {
  if (typeof value !== 'string') invalid()
  try { return JSON.parse(value) } catch { invalid() }
}

// Never pass through the source PNG, even without masks. Strip ancillary
// chunks, flatten hidden RGB and paint masks before the final user preview.
async function redact(row: WorkflowCheckpoint['frames'][number], masks: unknown): Promise<ReviewFrame> {
  if (row?.shot.status !== 'captured' || !row.platform || !Array.isArray(masks) || masks.length > maskLimit) invalid()
  const { width, height } = row.shot.metadata
  const source = Buffer.from(row.shot.png)
  if (source.length < 45 || source.length > MAX_IMAGE_BYTES || width * height > reviewPixelLimit ||
      source.readUInt32BE(16) !== width || source.readUInt32BE(20) !== height) invalid()
  const rects = Array.from(masks, mask => {
    if (!validMask(mask, width, height)) invalid()
    return mask
  })
  const image = await new Promise<PNG>((resolve, reject) => {
    new PNG().parse(source, (error, data) => error ? reject(error) : resolve(data))
  })
  if (image.width !== width || image.height !== height || image.data.length !== width * height * 4) invalid()
  const pixels = image.data
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3]
    if (alpha === 255) continue
    for (let channel = i; channel < i + 3; channel++)
      pixels[channel] = Math.round(pixels[channel] * alpha / 255) + 255 - alpha
    pixels[i + 3] = 255
  }
  const black = Buffer.from([0, 0, 0, 255])
  for (const box of rects) {
    for (let y = box.y; y < box.y + box.height; y++) {
      const offset = 4 * (y * width + box.x)
      pixels.fill(black, offset, offset + 4 * box.width)
    }
  }
  const clean = new PNG({ width, height })
  clean.data = pixels
  const png = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    clean.on('data', chunk => chunks.push(chunk)).once('error', reject)
      .once('end', () => resolve(Buffer.concat(chunks)))
    clean.pack()
  })
  return { platform: row.platform, png }
}

export class CheckpointReview {
  private pairs = new Map<string, Pair>()
  private current?: Preview
  private rendering = false
  private epoch = 0

  constructor(private allowed: () => readonly PhonePlatform[] = () => []) {}

  private remove(pair: Pair) {
    clearTimeout(pair.timer)
    for (const [code, entry] of this.pairs) if (entry === pair) this.pairs.delete(code)
    if (this.current?.pair === pair) this.current = undefined
  }

  // Starting another run or discarding a checkpoint revokes an approved
  // transfer immediately, including an in-flight preview.
  discard() {
    this.epoch++
    if (this.current) this.remove(this.current.pair)
  }

  reset() {
    this.discard()
    for (const pair of this.pairs.values()) this.remove(pair)
  }

  private authorize(pair: Pair, frames: ReviewFrame[]) {
    const allowed = this.allowed()
    if (Date.now() >= pair.expiresAt || !allowed.length ||
        frames.some(f => !allowed.includes(f.platform) || !pair.platforms.includes(f.platform))) {
      this.remove(pair)
      unavailable()
    }
  }

  private match(params: Params) {
    const state = this.current
    if (!state || state.id !== params.id || state.runId !== params.runId) unavailable()
    this.authorize(state.pair, state.frames)
    return state
  }

  async preview(value: Params, checkpoint?: WorkflowCheckpoint) {
    const { code, frames, checks } = value
    if (!checkpoint || value.runId !== checkpoint.runId || typeof code !== 'string' ||
        !Array.isArray(frames) || frames.length < 2 || frames.length > 3 ||
        !Array.isArray(checks) || !checks.length || checks.length > checkLimit) invalid()
    const pair = this.pairs.get(code)
    if (!pair) unavailable()
    if (this.rendering || this.current?.shared) throw new AutomationFault('BUSY', 'Review in progress')
    const items = Array.from(checks, text => {
      if (typeof text !== 'string' || !text.trim() || text.length > checkLength || /\p{C}/u.test(text)) invalid()
      return text.trim()
    })
    if (new Set(items).size !== items.length) invalid()
    const epoch = this.epoch
    this.current = undefined
    this.rendering = true
    try {
      const images: ReviewFrame[] = []
      let total = 0
      for (const entry of frames) {
        if (!isRecord(entry) || Object.keys(entry).length !== 2 || typeof entry.row !== 'number' ||
            !Number.isSafeInteger(entry.row)) invalid()
        const image = await redact(checkpoint.frames[entry.row], entry.masks)
        total += image.png.byteLength
        if (total > MAX_IMAGE_BYTES || images.some(frame => frame.platform === image.platform)) invalid()
        images.push(image)
        if (this.epoch !== epoch || this.pairs.get(code) !== pair) unavailable()
        this.authorize(pair, images)
      }
      const id = randomUUID()
      this.current = {
        id, runId: checkpoint.runId, pair, checks: items, frames: images, read: new Set(), shared: false,
      }
      return { review: { id, expiresAt: pair.expiresAt, checks: items, frames: images } }
    } finally {
      this.rendering = false
    }
  }

  share(value: Params) {
    const state = this.match(value)
    if (state.shared) unavailable()
    state.shared = true
    return {}
  }

  cancel(value: Params) {
    const state = this.match(value)
    if (state.shared) this.remove(state.pair)
    else this.current = undefined
    return {}
  }

  result(value: Params) {
    const state = this.match(value)
    if (!state.shared) unavailable()
    const { findings } = state
    if (findings) this.remove(state.pair)
    return { findings }
  }

  client(value: Params, clientId: string) {
    validateParameters(transportOperations['workflow.review'], value)
    const { command, frame, findings, reviewId, nonce } = value
    const platforms = parse(value.platforms)
    if (!clientId || typeof nonce !== 'string' || !Array.isArray(platforms) || !platforms.length ||
        !platforms.every(p => phonePlatforms.includes(p)) || new Set(platforms).size !== platforms.length) invalid()
    if (command === 'pair') {
      if (frame !== undefined || findings !== undefined || reviewId !== undefined) invalid()
      if (!this.allowed().some(p => platforms.includes(p))) unavailable()
      for (const pair of this.pairs.values()) {
        if (pair.expiresAt <= Date.now() || (pair.clientId === clientId && pair.nonce === nonce)) this.remove(pair)
      }
      if (this.pairs.size >= 8) throw new AutomationFault('BUSY', 'Too many pending reviews')
      const lifetime = 10 * 60_000
      const expiresAt = Date.now() + lifetime
      let code: string
      do { code = randomBytes(6).toString('hex') } while (this.pairs.has(code))
      const pair: Pair = {
        clientId, nonce, platforms, expiresAt, timer: setTimeout(() => this.remove(pair), lifetime).unref(),
      }
      this.pairs.set(code, pair)
      return { code, expiresAt }
    }
    // The desktop pairing code never grants read access. Only the private
    // adapter identity and nonce of the selected stdio connection can read.
    const state = this.current
    if (!state?.shared || state.pair.clientId !== clientId || nonce !== state.pair.nonce || state.findings ||
        state.frames.some(f => !platforms.includes(f.platform))) unavailable()
    this.authorize(state.pair, state.frames)
    const total = state.frames.length
    if (command === 'read') {
      if (findings !== undefined || reviewId !== undefined || typeof frame !== 'number' || frame > total) invalid()
      if (state.read.has(frame)) unavailable()
      const { platform, png } = state.frames[frame - 1]
      state.read.add(frame)
      return { reviewId: state.id, checks: state.checks, total, frame: { index: frame, platform }, bytes: png }
    }
    if (command !== 'submit' || frame !== undefined || reviewId !== state.id || state.read.size !== total) invalid()
    const rows = parseFindings(parse(findings))
    if (rows.length !== total * state.checks.length ||
        rows.some(row => row.frame > total || row.check > state.checks.length) ||
        new Set(rows.map(row => row.check + '/' + row.frame)).size !== rows.length) invalid()
    state.findings = rows.sort((a, b) => a.check - b.check || a.frame - b.frame)
    return { submitted: true }
  }
}
