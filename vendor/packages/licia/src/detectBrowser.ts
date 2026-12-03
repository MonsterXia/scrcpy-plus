// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import isBrowser = require('./isBrowser')
import toInt = require('./toInt')
import keys = require('./keys')

const agents: Record<string, RegExp> = {
  edge: /edge\/([0-9._]+)/,
  firefox: /firefox\/([0-9.]+)(?:\s|$)/,
  opera: /opera\/([0-9.]+)(?:\s|$)/,
  android: /android\s([0-9.]+)/,
  ios: /version\/([0-9._]+).*mobile.*safari.*/,
  safari: /version\/([0-9._]+).*safari/,
  chrome: /(?!chrom.*opr)chrom(?:e|ium)\/([0-9.]+)(:?\s|$)/,
}
const names = keys(agents)

function detectBrowser(ua?: string): { name: string; version: number } {
  const agent = (ua || (isBrowser ? navigator.userAgent : '')).toLowerCase()
  const ie = readVersion(agent, 'msie ')
  if (ie) return { version: ie, name: 'ie' }
  if (/trident\/7\./.test(agent)) return { version: 11, name: 'ie' }

  for (const name of names) {
    const match = agent.match(agents[name])
    if (!match) continue
    const major = toInt(match[1].split('.')[0])
    return { name, version: name === 'opera' ? readVersion(agent, 'version/') || major : major }
  }
  return { name: 'unknown', version: -1 }
}

function readVersion(agent: string, prefix: string): number | undefined {
  const start = agent.indexOf(prefix)
  if (start !== -1) return toInt(agent.substring(start + prefix.length, agent.indexOf('.', start)))
}

export = detectBrowser
