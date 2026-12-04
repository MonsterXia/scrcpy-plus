// SPDX-License-Identifier: MIT
export const applicationLogLimit = 512 * 1024
export const applicationLogPrefix = /^(\d{2}:\d{2}:\d{2}\.\d{3})([ \t]+)([DIWE?])([ \t]+)([^:\s]+:)/
const chunkLimit = 8192

export function applicationLogTimestamp() {
  const now = new Date()
  return now.toTimeString().slice(0, 8) + '.' + String(now.getMilliseconds()).padStart(3, '0')
}

function tail(text: string, start: number) {
  const code = text.charCodeAt(start)
  if (start > 0 && code >= 0xdc00 && code <= 0xdfff) start++
  return text.slice(start)
}

export class ApplicationLogBuffer {
  private chunks: string[] = []
  private length = 0
  private end = 0

  append(text: string) {
    if (!text) return text
    this.end += text.length
    const chunk = tail(text, Math.max(0, text.length - applicationLogLimit))
    this.chunks.push(chunk)
    this.length += chunk.length
    while (this.length > applicationLogLimit || this.chunks.length > chunkLimit) {
      const first = this.chunks[0]
      const excess = this.length - applicationLogLimit
      if (this.chunks.length > chunkLimit || excess >= first.length) {
        this.chunks.shift()
        this.length -= first.length
      } else {
        const remaining = tail(first, excess)
        this.chunks[0] = remaining
        this.length -= first.length - remaining.length
      }
    }
    return chunk
  }

  snapshot() {
    return this.chunks.slice()
  }

  text() {
    return this.chunks.join('')
  }

  get startOffset() {
    return this.end - this.length
  }

  clear() {
    this.chunks = []
    this.length = 0
  }
}
