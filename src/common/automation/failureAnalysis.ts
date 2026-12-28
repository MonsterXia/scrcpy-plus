// SPDX-License-Identifier: MIT
import { invalid, isRecord } from './protocol'

export const analysisLimits = { steps: 10, lines: 12, lineLength: 1024, totalLength: 8192 } as const
export type AnalysisEvidence =
  | { id: string; action: string; ok: boolean; code?: string }
  | { id: string; text: string }

interface AnalysisItem {
  text: string
  source: string
}
export interface FailureAnalysis {
  facts: AnalysisItem[]
  hypotheses: AnalysisItem[]
  suggestions: AnalysisItem[]
  insufficient: string
}

const sourcePattern = /^(?:step|log):[1-9][0-9]{0,2}$/
const plainText = { type: 'string', maxLength: 320 } as const
const section = {
  type: 'array',
  maxItems: 6,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['text', 'source'],
    properties: {
      text: { ...plainText, minLength: 1 },
      source: { type: 'string', pattern: sourcePattern.source },
    },
  },
} as const
export const analysisSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['facts', 'hypotheses', 'suggestions', 'insufficient'],
  properties: { facts: section, hypotheses: section, suggestions: section, insufficient: plainText },
} as const

function fields(value: unknown, required: readonly string[]) {
  if (!isRecord(value) || Object.keys(value).length !== required.length ||
      !required.every(key => Object.hasOwn(value, key))) invalid('Invalid analysis fields')
  return value
}

function text(value: unknown) {
  if (typeof value !== 'string' || value.length > plainText.maxLength || !value.trim() ||
      /[\p{C}\p{Zl}\p{Zp}]/u.test(value)) invalid('Expected a short plain text line')
  return value
}

function items(value: unknown): AnalysisItem[] {
  if (!Array.isArray(value) || value.length > section.maxItems) invalid('Invalid analysis section')
  return Array.from(value, item => {
    const row = fields(item, section.items.required)
    if (typeof row.source !== 'string' || !sourcePattern.test(row.source)) invalid('Cite one evidence ID')
    return { text: text(row.text), source: row.source }
  })
}

// The desktop additionally checks every source against the approved evidence.
export function parseAnalysis(value: unknown): FailureAnalysis {
  const data = fields(value, analysisSchema.required)
  const facts = items(data.facts)
  const hypotheses = items(data.hypotheses)
  const suggestions = items(data.suggestions)
  const insufficient = data.insufficient === '' ? '' : text(data.insufficient)
  if (insufficient) {
    if (!facts.length && !suggestions.length) invalid('Include a supported fact or suggestion')
  } else if (!facts.length || !hypotheses.length || !suggestions.length) {
    invalid('Complete each section or explain what evidence is missing')
  }
  return { facts, hypotheses, suggestions, insufficient }
}
