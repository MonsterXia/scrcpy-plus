// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import clamp = require('./clamp')
import meta = require('./meta')
import trim = require('./trim')

function viewportScale(): number {
  const content = meta('viewport')
  if (!content) return 1
  const scales = { 'initial-scale': 1, 'minimum-scale': 0.25, 'maximum-scale': 5 }
  for (const item of content.split(',')) {
    const parts = trim(item).split('=')
    const key = parts[0]
    if (key === 'initial-scale' || key === 'minimum-scale' || key === 'maximum-scale') {
      scales[key] = Number(parts[1])
    }
  }
  const result = clamp(scales['initial-scale'], scales['minimum-scale'], scales['maximum-scale'])
  return result === result ? result : 1
}

export = viewportScale
