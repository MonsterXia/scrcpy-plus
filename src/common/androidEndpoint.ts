// SPDX-License-Identifier: MIT
// The address and port are confirmed separately. Never accept ADB commands,
// service names, URLs, implicit ports or alternate numeric IPv4 spellings.
export function androidEndpoint(address: string, port: string): string | undefined {
  if (typeof address !== 'string' || typeof port !== 'string' || address.length > 41 ||
      !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return
  const parts = address.split('.')
  if (parts.length === 4 && parts.every(part => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)) {
    const first = Number(parts[0])
    if (first > 0 && first !== 127 && first < 224) return address + ':' + port
    return
  }
  const literal = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address
  if (!/^[0-9a-fA-F:]{2,39}$/.test(literal) || !literal.includes(':')) return
  try {
    const host = new URL('http://[' + literal + ']').hostname
    if (host !== '[::]' && host !== '[::1]' && !/^\[(?:ff[0-9a-f]{2}:|::ffff:)/.test(host)) return host + ':' + port
  } catch { /* malformed IPv6 literal */ }
}
