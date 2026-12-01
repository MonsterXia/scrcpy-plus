// SPDX-License-Identifier: MIT
import isBrowser = require('./isBrowser')
import isNode = require('./isNode')

declare const process: { platform: string; env: { OSTYPE?: string } }

// Mobile agents can advertise several desktop systems for compatibility.
const userAgentRules: [RegExp, string][] = [
  [/windows phone/, 'windows phone'],
  [/win/, 'windows'],
  [/android/, 'android'],
  [/iphone|ipad|ipod/, 'ios'],
  [/mac/, 'os x'],
  [/linux/, 'linux'],
]

function detectOs(ua?: string): string {
  const agent = ua || (isBrowser && navigator.userAgent)
  if (agent) {
    const text = agent.toLowerCase()
    for (const [token, system] of userAgentRules) {
      if (token.test(text)) return system
    }
    return 'unknown'
  }

  if (isNode) {
    const platform = process.platform
    if (platform === 'win32') return 'windows'
    const shell = process.env.OSTYPE
    if (shell === 'msys' || shell === 'cygwin') return 'windows'
    switch (platform) {
      case 'darwin': return 'os x'
      case 'linux': return 'linux'
    }
  }
  return 'unknown'
}

export = detectOs
