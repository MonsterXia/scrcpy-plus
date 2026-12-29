// SPDX-License-Identifier: MIT
import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom'
import { readPackageEntry } from './packageEntry'

const keys = new Set(['CFBundleIdentifier', 'CFBundleShortVersionString', 'CFBundleVersion'])
type Select = (key: string) => boolean

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid IPA metadata')
}

function projection(select?: Select) {
  const values = new Map<string, string | undefined>()
  const seen = new Set<string>()
  let size = 0
  function add(key: string, read: () => string | undefined) {
    if (!select && !keys.has(key)) return
    check(key.length <= 512 && !seen.has(key))
    seen.add(key)
    if (select && !select(key)) return
    const value = read()
    if (!select) check(value !== undefined)
    size += key.length + (value?.length ?? 0)
    if (select && (size > 131072 || (value?.length ?? 0) > 4096)) throw Error('limit')
    values.set(key, value)
  }
  return { values, add }
}

// Bound the XML parser's work before it builds and normalizes a DOM. Only
// the standard plist DOCTYPE (without an internal subset) is applicable.
function boundXml(xml: string) {
  const markup = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^<>]{1,256}>/y
  let depth = 0
  let count = 0
  for (let offset = xml.indexOf('<'); offset >= 0; offset = xml.indexOf('<', markup.lastIndex)) {
    markup.lastIndex = offset
    const tag = markup.exec(xml)?.[0]
    check(!!tag)
    if (++count > 16384) throw Error('limit')
    if (tag.startsWith('<!--') || tag.startsWith('<![CDATA[') || tag.startsWith('<?xml ')) continue
    if (tag.startsWith('<!')) {
      check(/^<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>$/.test(tag))
      continue
    }
    check(/^<\/?(?:plist|key|dict|array|string|data|integer|real|date|true|false)\s*\/?>$/.test(tag) ||
      /^<plist\s+version\s*=\s*["']1\.0["']\s*>$/.test(tag))
    if (tag.startsWith('</')) check(--depth >= 0)
    else if (!tag.endsWith('/>') && ++depth > 64) throw Error('limit')
  }
  check(depth === 0)
}

function xmlFields(bytes: Buffer, select?: Select) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  check(!/<!ENTITY/i.test(xml))
  if (select) boundXml(xml)
  const parser = new DOMParser({ onError: onWarningStopParsing })
  const plist = parser.parseFromString(xml, 'application/xml').documentElement
  check(plist?.tagName === 'plist' && plist.children.length === 1 && plist.children[0].tagName === 'dict')
  if (select) {
    for (const parent of [plist, plist.children[0]]) {
      for (let node = parent.firstChild; node; node = node.nextSibling) {
        if (node.nodeType !== 1 && node.nodeType !== 8) check(!node.textContent?.trim())
      }
    }
  }
  const children = plist.children[0].children
  check(children.length <= 2048 && children.length % 2 === 0)
  const { values, add } = projection(select)
  for (let i = 0; i < children.length; i += 2) {
    const key = children[i]
    const value = children[i + 1]
    check(key.tagName === 'key' && !key.children.length && value.tagName !== 'key')
    add(key.textContent || '', () =>
      value.tagName === 'string' && !value.children.length ? value.textContent || '' : undefined)
  }
  return values
}

// Inspect only the top dictionary and selected strings so that duplicate keys
// remain visible and recursive references cannot expand during preview.
function binaryFields(bytes: Buffer, select?: Select) {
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
  if (select) {
    // Validate references without expanding shared containers into JS objects.
    const active = new Set<number>()
    const checked = new Set<number>()
    let remaining = 65536
    function visit(ref: number) {
      if (--remaining < 0 || active.size >= 64) throw Error('limit')
      if (checked.has(ref)) return
      check(!active.has(ref))
      const { type, pos, length } = object(ref)
      if (type === 0xa || type === 0xd) {
        const refs = type === 0xd ? length * 2 : length
        check(pos + refs * refSize <= table)
        active.add(ref)
        for (let i = 0; i < refs; i++) visit(integer(pos + i * refSize, refSize))
        active.delete(ref)
      } else if (type === 0) check(length === 8 || length === 9)
      else if (type === 1) check(length <= 4 && pos + 2 ** length <= table)
      else if (type === 2) check((length === 2 || length === 3) && pos + 2 ** length <= table)
      else if (type === 3) check(length === 3 && pos + 8 <= table)
      else check(type >= 4 && type <= 6 && pos + length * (type === 6 ? 2 : 1) <= table)
      checked.add(ref)
    }
    visit(top)
  }
  function stringAt(index: number, optional = false) {
    const { type, length, pos } = object(integer(root.pos + index * refSize, refSize))
    if (optional && type !== 5 && type !== 6) return
    if (optional && length > 4096) throw Error('limit')
    check((type === 5 || type === 6) && (optional || length <= 512))
    const end = pos + length * (type === 6 ? 2 : 1)
    check(end <= table)
    const data = bytes.subarray(pos, end)
    if (type === 5) {
      check(data.every(b => b < 128))
      return data.toString('ascii')
    }
    return new TextDecoder('utf-16be', { fatal: true, ignoreBOM: true }).decode(data)
  }
  const { values, add } = projection(select)
  for (let i = 0; i < root.length; i++) {
    const key = stringAt(i)
    check(key !== undefined)
    add(key, () => stringAt(i + root.length, !!select))
  }
  return values
}

// Deployment requires string-valued identity fields. Offline analysis also
// needs to distinguish a present non-string field from an absent declaration.
export function readPlistFields(bytes: Buffer, select?: Select) {
  if (select && bytes.length > 512 * 1024) throw Error('limit')
  check(bytes.length <= 512 * 1024)
  return bytes.toString('utf8', 0, 8) === 'bplist00' ? binaryFields(bytes, select) : xmlFields(bytes, select)
}

export async function readIpaMetadata(file: string) {
  const bytes = await readPackageEntry(file, name => {
    check(!name.startsWith('/') && !name.includes('//') && !/[\\\p{Cc}]/u.test(name) && !/(^|\/)\.{1,2}(\/|$)/.test(name))
    if (!/^Payload\/[^/]+\.app\/Info\.plist$/i.test(name)) return false
    check(name.startsWith('Payload/') && name.endsWith('.app/Info.plist'))
    return true
  })
  const values = readPlistFields(bytes)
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
