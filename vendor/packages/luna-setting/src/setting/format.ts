// SPDX-License-Identifier: MIT
import { micromark } from 'micromark'

export function markdown(source = '') {
  return micromark(source)
}

export function progress(value: number, min: number, max: number) {
  return (max > min ? Math.max(0, Math.min(100, 100 * (value - min) / (max - min))) : 0) + '%'
}

export function matches(text: string, filter?: string | RegExp) {
  if (filter instanceof RegExp) {
    const saved = filter.lastIndex
    filter.lastIndex = 0
    const result = filter.test(text)
    filter.lastIndex = saved
    return result
  }
  return text.toLowerCase().includes((filter || '').trim().toLowerCase())
}

