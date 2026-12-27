// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.2.0
 * callMode: legacy
 */
const spellings: Record<string, string> = {
  'content-md5': 'Content-MD5', dnt: 'DNT', etag: 'ETag', 'last-event-id': 'Last-Event-ID',
  tcn: 'TCN', te: 'TE', 'www-authenticate': 'WWW-Authenticate', 'x-dnsprefetch-control': 'X-DNSPrefetch-Control',
}

const normalizeHeader = function exports(header: string): string {
  const lower = header.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(spellings, lower)) return spellings[lower]
  const parts = header.split('-')
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    parts[i] = part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
  }
  return parts.join('-')
}

export = normalizeHeader
