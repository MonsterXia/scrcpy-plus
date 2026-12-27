// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import memoize = require('./memoize')
import camelCase = require('./camelCase')

const cssSupports: (name: string, val?: string) => boolean = memoize(
  (name: string, value?: string) => {
    if (value === undefined) return (style as unknown as Record<string, unknown>)[camelCase(name)] !== undefined
    style.cssText = ''
    style.cssText = name + ':' + value
    return !!style.length
  },
  (name: string, value?: string) => name + ' ' + value,
)
const style = document.createElement('p').style

export = cssSupports
