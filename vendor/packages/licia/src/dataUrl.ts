// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import convertBin = require('./convertBin')
import isDataUrl = require('./isDataUrl')
import isStr = require('./isStr')
import trim = require('./trim')
import decodeUriComponent = require('./decodeUriComponent')

function parse(url: string) {
  if (!isDataUrl(url)) return null
  const comma = url.indexOf(',')
  let header = trim(url.slice(5, comma))
  const base64 = header.slice(-7) === ';base64'
  if (base64) header = header.slice(0, -7)
  let mime = header
  let charset = ''
  if (header.indexOf('charset=') >= 0) {
    mime = header.split(';')[0]
    charset = header.split('charset=')[1]
  }
  mime = mime || 'text/plain'
  let data = trim(url.slice(comma + 1))
  if (!base64 && mime.indexOf('text/') === 0) data = decodeUriComponent(data)
  return { data, mime, charset, base64 }
}

function stringify(data: convertBin.Source, mime: string,
  options: { base64?: boolean; charset?: string } = {}): string {
  if (options.base64 === undefined) options.base64 = true
  if (options.charset === undefined) options.charset = ''
  let header = 'data:' + mime
  if (options.charset && mime.indexOf('text/') === 0) header += ';charset=' + options.charset
  if (!isStr(data)) {
    data = convertBin(data, 'base64')
    options.base64 = true
  }
  if (options.base64) return header + ';base64,' + data
  if (mime === '' || mime.indexOf('text/') === 0) data = encodeURIComponent(data)
  return header + ',' + data
}

export = { parse, stringify }
