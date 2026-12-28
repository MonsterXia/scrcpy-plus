// SPDX-License-Identifier: MIT
import { checkLimit, type ReviewFinding } from './checkpointReview'
import { invalid, transportOperations, validateParameters, type ParameterSchema } from './protocol'

const fields = {
  frame: transportOperations['workflow.review'].parameters.frame,
  check: { type: 'integer', minimum: 1, maximum: checkLimit },
  verdict: { type: 'string', enum: ['match', 'different', 'uncertain'] },
  location: { type: 'string', minLength: 1, maxLength: 120 },
  evidence: { type: 'string', minLength: 1, maxLength: 240 },
  doubt: { type: 'string', maxLength: 240 },
} as const satisfies Record<keyof ReviewFinding, ParameterSchema>
const required = Object.keys(fields)
const finding = { parameters: fields, required, description: '', readOnly: true }

export const findingsSchema = {
  type: 'array',
  minItems: 1,
  maxItems: fields.frame.maximum! * checkLimit,
  items: { type: 'object', properties: fields, required, additionalProperties: false },
} as const

// The desktop additionally checks coverage against the approved images and checks.
export function parseFindings(value: unknown): ReviewFinding[] {
  if (!Array.isArray(value) || value.length < findingsSchema.minItems || value.length > findingsSchema.maxItems)
    invalid('Expected one finding per frame and check')
  for (const item of value) {
    validateParameters(finding, item)
    if ([item.location, item.evidence, item.doubt].some((text) => /\p{C}/u.test(text)))
      invalid('Use plain text without control characters')
    if (!item.location.trim() || !item.evidence.trim()) invalid('Describe the location and evidence')
    if (item.verdict === 'uncertain' && !item.doubt.trim()) invalid('Explain any uncertainty')
  }
  return value
}
