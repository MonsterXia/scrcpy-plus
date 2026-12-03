// SPDX-License-Identifier: MIT
import base64 = require('./base64')
import hex = require('./hex')
import utf8 = require('./utf8')

function strToBytes(text: string, encoding = 'utf8'): number[] {
  if (encoding === 'base64') return base64.decode(text)
  if (encoding === 'hex') return hex.decode(text)
  const binary = encoding === 'utf8' ? utf8.encode(text) : text
  const bytes = new Array<number>(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i) & 255
  return bytes
}

export = strToBytes
