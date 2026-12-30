// SPDX-License-Identifier: MIT
import { previewLink } from '../appLinks'
import type { StepReport, WorkflowStep } from './workflow'
import { appliesTo, phonePlatforms } from './phone'
import { invalid, isRecord } from './protocol'
import { isVariableName } from './workflowVariables'

// Both reporting boundaries keep only known outcomes. Diagnostic fields
// can contain the complete address, even on a rejected or failed launch.
export function linkOutcome(reply: unknown): NonNullable<StepReport['link']> {
  if (isRecord(reply)) {
    const { receipt, state } = reply
    if (receipt === 'accepted' && (state === 'matched' || state === 'wrongApp' || state === 'browser' ||
        state === 'chooser' || state === 'timeout' || state === 'unavailable' ||
        state === 'cancelled' || state === 'disconnected')) return { receipt, state }
    if (receipt === 'rejected' || receipt === 'unmatched') return { receipt, state: receipt }
    if (receipt === 'unsent' || receipt === 'unknown') {
      return { receipt, state: state === 'cancelled' || state === 'timeout' ||
        state === 'disconnected' || (receipt === 'unsent' && state === 'unmatched') ? state : 'unavailable' }
    }
  }
  return { receipt: 'unknown', state: 'unavailable' }
}

// Only a non-sensitive route and query names may be saved. A placeholder
// always occupies an entire value, never an authority, path or query name.
function template(url: string) {
  if (typeof url !== 'string' || url.includes('#')) return
  const route = previewLink(url)
  if (!route || /[{}]/.test(route.base)) return
  const fields: { key: string; variable: string }[] = []
  if (url !== route.base) {
    for (const part of url.slice(route.base.length + 1).split('&')) {
      const match = /^([a-z][\w.[\]-]{0,39})=\{([a-z][\w]{0,47})\}$/i.exec(part)
      if (!match || !isVariableName(match[2])) return
      fields.push({ key: match[1], variable: match[2] })
    }
  }
  return { base: route.base, fields }
}

export function validLinkTemplate(url: string) {
  return !!template(url)
}

export function linkVariables(url: string) {
  return template(url)?.fields.map(field => field.variable) ?? []
}

export function resolveLink(url: string, variables: Record<string, string>) {
  const parsed = template(url)
  if (!parsed) invalid('Invalid app link template')
  const params = parsed.fields.map(({ key, variable }) => {
    if (!Object.hasOwn(variables, variable)) invalid('Missing app link variable')
    try { return key + '=' + encodeURIComponent(variables[variable]) }
    catch { invalid('Invalid app link variable') }
  })
  const resolved = parsed.base + (params.length ? '?' + params.join('&') : '')
  if (!previewLink(resolved)) invalid('Invalid or oversized app link')
  return resolved
}

export function invalidLinkStep(steps: WorkflowStep[]) {
  return steps.findIndex((step, index) => step.action === 'open_link' &&
    phonePlatforms.some(platform => appliesTo(step, platform) &&
      steps.slice(0, index).some(before => appliesTo(before, platform))))
}
