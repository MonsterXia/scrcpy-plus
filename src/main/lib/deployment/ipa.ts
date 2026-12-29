// SPDX-License-Identifier: MIT
import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom'
import { readPackageEntry } from './packageEntry'

const keys = new Set(['CFBundleIdentifier', 'CFBundleShortVersionString', 'CFBundleVersion'])

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid IPA metadata')
}

function xmlFields(bytes: Buffer) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  check(!/<!ENTITY/i.test(xml))
  const parser = new DOMParser({ onError: onWarningStopParsing })
  const plist = parser.parseFromString(xml, 'application/xml').documentElement
  check(plist?.tagName === 'plist' && plist.children.length === 1 && plist.children[0].tagName === 'dict')
  const children = plist.children[0].children
  check(children.length <= 2048 && children.length % 2 === 0)
  const values = new Map<string, string>()
  for (let i = 0; i < children.length; i += 2) {
    const key = children[i]
    const value = children[i + 1]
    check(key.tagName === 'key' && !key.children.length && value.tagName !== 'key')
    const name = key.textContent || ''
    if (!keys.has(name)) continue
    check(!values.has(name) && value.tagName === 'string' && !value.children.length)
    values.set(name, value.textContent || '')
  }
  return values
}

// Inspect only the top dictionary and selected strings so that duplicate keys
// remain visible and recursive references cannot expand during preview.
function binaryFields(bytes: Buffer) {
  const trailer = bytes.length - 32
  check(trailer > 8)
  const offsetSize = bytes[trailer + 6]
  const refSize = bytes[trailer + 7]
  const integer = (at: number, size: number) =>
    size === 8 ? Number(bytes.readBigUInt64BE(at)) : bytes.readUIntBE(at, size)
  const count = integer(trailer + 8, 8)
  const top = integer(trailer + 16, 8)
  const table = integer(trailer + 24, 8)
  check([1, 2, 4, 8].includes(offsetSize) && [1, 2, 4, 8].includes(refSize) &&
    count <= 32768 && table > 8 && table + count * offsetSize === trailer)
  function object(ref: number) {
    check(ref < count)
    let pos = integer(table + ref * offsetSize, offsetSize)
    check(pos >= 8 && pos < table)
    const tag = bytes[pos++]
    let length = tag & 15
    if (length === 15) {
      const marker = bytes[pos++]
      check(marker >= 0x10 && marker <= 0x13)
      const width = 1 << (marker & 15)
      length = integer(pos, width)
      pos += width
    }
    return { type: tag >> 4, length, pos }
  }
  const root = object(top)
  check(root.type === 0xd && root.length <= 1024 && root.pos + 2 * root.length * refSize <= table)
  function stringAt(index: number) {
    const { type, length, pos } = object(integer(root.pos + index * refSize, refSize))
    check((type === 5 || type === 6) && length <= 512)
    const end = pos + length * (type === 6 ? 2 : 1)
    check(end <= table)
    const data = bytes.subarray(pos, end)
    if (type === 5) {
      check(data.every(b => b < 128))
      return data.toString('ascii')
    }
    return new TextDecoder('utf-16be', { fatal: true, ignoreBOM: true }).decode(data)
  }
  const values = new Map<string, string>()
  for (let i = 0; i < root.length; i++) {
    const key = stringAt(i)
    if (!keys.has(key)) continue
    check(!values.has(key))
    values.set(key, stringAt(i + root.length))
  }
  return values
}

export async function readIpaMetadata(file: string) {
  const bytes = await readPackageEntry(file, name => {
    check(!name.startsWith('/') && !name.includes('//') && !/[\\\p{Cc}]/u.test(name) && !/(^|\/)\.{1,2}(\/|$)/.test(name))
    if (!/^Payload\/[^/]+\.app\/Info\.plist$/i.test(name)) return false
    check(name.startsWith('Payload/') && name.endsWith('.app/Info.plist'))
    return true
  })
  check(bytes.length <= 512 * 1024)
  const values = bytes.toString('utf8', 0, 8) === 'bplist00' ? binaryFields(bytes) : xmlFields(bytes)
  const identifier = values.get('CFBundleIdentifier') || ''
  // Keep a missing short version distinct from a build with the same text.
  const version = values.get('CFBundleShortVersionString') || ''
  const versionCode = values.get('CFBundleVersion')
  check(/^[a-z0-9][a-z0-9.-]{0,254}$/i.test(identifier) && !identifier.includes('..') && !identifier.endsWith('.'))
  check(!!(version || versionCode))
  for (const value of [version, versionCode]) {
    if (value !== undefined) check(value.length <= 512 && value.trim() === value && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))
  }
  return { identifier, version, versionCode }
}
