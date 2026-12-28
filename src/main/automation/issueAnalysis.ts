// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { type AnalysisEvidence, type FailureAnalysis, parseAnalysis } from '../../common/automation/failureAnalysis'
import type { PhonePlatform } from '../../common/automation/phone'
import { AutomationFault, invalid, transportOperations, validateParameters } from '../../common/automation/protocol'
import { parseConnection, parseField, ReviewPairs, type ReviewPair } from './reviewPairs'

type Params = Record<string, unknown>
interface Selection {
  platform: PhonePlatform
  evidence: AnalysisEvidence[]
  current(): boolean
}
interface Preview extends Selection {
  pair: ReviewPair
  runId: number
  row: number
  id: string
  phase: 'preview' | 'shared' | 'read'
  analysis?: FailureAnalysis
}

function unavailable(): never {
  throw new AutomationFault('NOT_FOUND', 'No active analysis for this connection')
}

// No device, script, report writer or log reader is available to the client.
// The renderer only authorizes the exact main-process snapshot it previewed.
export class IssueAnalysis {
  private active?: Preview
  private pairs = new ReviewPairs(pair => {
    if (this.active?.pair === pair) this.active = undefined
  })

  constructor(private allowed: () => readonly PhonePlatform[] = () => []) {}

  discard() {
    if (this.active) this.pairs.remove(this.active.pair)
  }

  reset() {
    this.pairs.reset()
  }

  private authorize(pair: ReviewPair, { platform, current }: Selection) {
    if (Date.now() >= pair.expiresAt || !pair.platforms.includes(platform) ||
        !this.allowed().includes(platform) || !current()) {
      this.pairs.remove(pair)
      unavailable()
    }
  }

  preview({ runId, row, code }: Params, selection: Selection) {
    if (typeof runId !== 'number' || typeof row !== 'number' || typeof code !== 'string') invalid()
    const pair = this.pairs.get(code)
    if (!pair) unavailable()
    if (this.active && this.active.phase !== 'preview') throw new AutomationFault('BUSY', 'Analysis in progress')
    this.authorize(pair, selection)
    const id = randomUUID()
    this.active = { ...selection, pair, runId, row, id, phase: 'preview' }
    return { analysisPreview: { id, expiresAt: pair.expiresAt, evidence: structuredClone(selection.evidence) } }
  }

  private match({ runId, row, id }: Params) {
    const state = this.active
    if (!state || state.id !== id || state.runId !== runId || state.row !== row) unavailable()
    this.authorize(state.pair, state)
    return state
  }

  share(value: Params) {
    const state = this.match(value)
    if (state.phase !== 'preview') unavailable()
    state.phase = 'shared'
    return {}
  }

  cancel(value: Params) {
    const state = this.match(value)
    if (state.phase === 'preview') this.active = undefined
    else this.discard()
    return {}
  }

  result(value: Params) {
    const state = this.match(value)
    if (state.phase === 'preview') unavailable()
    const { analysis } = state
    if (analysis) this.discard()
    return { analysis }
  }

  client(value: Params, clientId: string) {
    validateParameters(transportOperations['workflow.analysis'], value)
    const { command, analysisId, analysis } = value
    const connection = parseConnection(value, clientId)
    if (command !== 'submit' && (analysisId !== undefined || analysis !== undefined)) invalid()
    if (command === 'pair') {
      if (!this.allowed().some(p => connection.platforms.includes(p))) unavailable()
      return this.pairs.create(connection)
    }
    const state = this.active
    if (!state || state.phase === 'preview' || state.analysis || state.pair.clientId !== clientId ||
        state.pair.nonce !== connection.nonce || !connection.platforms.includes(state.platform)) unavailable()
    this.authorize(state.pair, state)
    if (command === 'read') {
      if (state.phase !== 'shared') unavailable()
      state.phase = 'read'
      return { analysisId: state.id, evidence: structuredClone(state.evidence) }
    }
    if (command !== 'submit' || state.phase !== 'read' || analysisId !== state.id) invalid()
    const result = parseAnalysis(parseField(analysis))
    const sources = new Set(state.evidence.map(item => item.id))
    if ([...result.facts, ...result.hypotheses, ...result.suggestions].some(item => !sources.has(item.source))) invalid()
    state.analysis = result
    return { submitted: true }
  }
}
