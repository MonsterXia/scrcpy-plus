// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.1
 * callMode: legacy
 */
function ipv4(text: string): boolean {
  const octets = text.split('.')
  if (octets.length !== 4) return false
  for (const octet of octets) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(octet) || +octet > 255) return false
  }
  return true
}

function ipv6(text: string): boolean {
  const zone = text.indexOf('%')
  if (zone >= 0) {
    if (!/^[0-9a-zA-Z]+$/.test(text.slice(zone + 1))) return false
    text = text.slice(0, zone)
  }
  if (text.indexOf(':') < 0) return false
  const halves = text.split('::')
  if (halves.length > 2) return false
  const compressed = halves.length === 2
  const left = halves[0] || !compressed ? halves[0].split(':') : []
  const right = compressed && halves[1] ? halves[1].split(':') : []
  const groups = left.concat(right)
  let units = 0
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]
    if (/^[0-9a-fA-F]{1,4}$/.test(group)) units++
    // Dotted tails must be at the very end, including after any compression.
    else if (i === groups.length - 1 && (!compressed || right.length > 0) && ipv4(group)) units += 2
    else return false
  }
  return compressed ? units < 8 : units === 8
}

function isIp(str: string): boolean {
  return isIp.v4(str) || isIp.v6(str)
}

namespace isIp {
  // String#concat has RegExp.test's string-hint coercion (and rejects Symbols).
  export function v4(str: string): boolean { return ipv4(''.concat(str)) }
  export function v6(str: string): boolean { return ipv6(''.concat(str)) }
}

export = isIp
