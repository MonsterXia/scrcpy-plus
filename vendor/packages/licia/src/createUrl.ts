// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import CompatBlob = require('./Blob')
import defaults = require('./defaults')
import isBlob = require('./isBlob')
import isFile = require('./isFile')
import toArr = require('./toArr')

function createUrl(data: any, options?: { type?: string }): string {
  const settings = options || {}
  defaults(settings, { type: 'text/plain' })
  const body = isBlob(data) || isFile(data) ? data : new CompatBlob(toArr(data), settings)
  return URL.createObjectURL(body)
}

export = createUrl
