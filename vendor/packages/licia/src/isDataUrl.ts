// SPDX-License-Identifier: MIT
import trim = require('./trim')

const mediaType = /^[a-z]+\/[a-z0-9.+-]+$/i
const parameter = /^[a-z0-9!#$%*+.{}|`~-]+=[a-z0-9!#$%*+.{}|`~-]+$/i
const invalidPayload = /[^a-z0-9!$&',()*+;=._~:@/?%\s-]/i

function isDataUrl(value: string): boolean {
  const text = trim(value)
  if (text.slice(0, 5).toLowerCase() !== 'data:') return false
  const comma = text.indexOf(',')
  if (comma < 0 || invalidPayload.test(text.slice(comma + 1))) return false
  const header = text.slice(5, comma).replace(/;base64$/i, '')
  if (!header) return true
  const fields = header.split(';')
  if (!mediaType.test(fields[0])) return false
  for (let i = 1; i < fields.length; i++) {
    if (!parameter.test(fields[i])) return false
  }
  return true
}

export = isDataUrl
