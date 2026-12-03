// SPDX-License-Identifier: MIT
import base64 = require('./base64')
import hex = require('./hex')
import utf8 = require('./utf8')

function bytesToStr(input: number[] | Uint8Array | ArrayBufferView, encoding = 'utf8'): string {
  if (encoding === 'base64') return base64.encode(input)
  if (encoding === 'hex') return hex.encode(input)
  const bytes = input as ArrayLike<number>
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return encoding === 'utf8' ? utf8.decode(binary) : binary
}

export = bytesToStr
