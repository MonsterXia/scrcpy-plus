// SPDX-License-Identifier: MIT
import { micromark } from 'micromark'

export function markdown(source = '') {
  return micromark(source)
}

export function progress(value: number, min: number, max: number) {
  return (max > min ? Math.max(0, Math.min(100, 100 * (value - min) / (max - min))) : 0) + '%'
}

export function matches(text: string, filter?: string | RegExp) {
  if (!filter) return true
  if (typeof filter === 'string') return text.toLowerCase().includes(filter.trim().toLowerCase())
  // RegExp values from another window have a different prototype. Use a fresh
  // cursor for each row without changing the caller's global/sticky expression.
  return new RegExp(filter.source, filter.flags).test(text)
}
