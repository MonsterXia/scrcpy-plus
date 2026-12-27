// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Url = require('./Url')

type Origin = Pick<Url, 'protocol' | 'hostname'> & { port: number | string }

function normalizePort(origin: Origin): void {
  // The legacy default checks the spelling without a colon. Url emits "https:",
  // so even a parsed HTTPS URL defaults to 80, not 443.
  origin.port = (+origin.port | 0) || (origin.protocol === 'https' ? 443 : 80)
}

const sameOrigin = function exports(url1: string, url2: string): boolean {
  const left: Origin = new Url(url1)
  const right: Origin = new Url(url2)
  normalizePort(left)
  normalizePort(right)
  return left.protocol === right.protocol && left.hostname === right.hostname && left.port === right.port
}

export = sameOrigin
