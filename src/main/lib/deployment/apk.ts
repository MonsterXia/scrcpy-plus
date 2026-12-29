// SPDX-License-Identifier: MIT
import { readPackageEntry } from './packageEntry'

export const noIndex = 0xffffffff
export const androidNamespace = 'http://schemas.android.com/apk/res/android'
const stringType = 0x03

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid or unsupported APK manifest')
}

// Android ResStringPool_header. Resolve only the requested strings.
export function stringPool(pool: Buffer) {
  const header = pool.readUInt16LE(2)
  const count = pool.readUInt32LE(8)
  const styles = pool.readUInt32LE(12)
  const utf8 = !!(pool.readUInt32LE(16) & 0x100)
  const start = pool.readUInt32LE(20)
  const end = pool.readUInt32LE(24) || pool.length
  check(header >= 28 && header + (count + styles) * 4 <= start && start < end && end <= pool.length)
  const decoder = new TextDecoder(utf8 ? 'utf-8' : 'utf-16le', { fatal: true, ignoreBOM: true })
  return (index: number) => {
    check(index < count)
    let pos = start + pool.readUInt32LE(header + index * 4)
    function length8() {
      const first = pool.readUInt8(pos++)
      return first & 0x80 ? ((first & 0x7f) << 8) | pool.readUInt8(pos++) : first
    }
    // UTF-8 has two lengths (UTF-16 code units and bytes). Long UTF-16
    // strings have bit 15 set and exceed our metadata limit.
    const units = utf8 ? length8() : pool.readUInt16LE(pos)
    if (!utf8) pos += 2
    const bytes = utf8 ? length8() : units * 2
    const stop = pos + bytes
    check(units <= 1024 && bytes <= 4096 && stop + (utf8 ? 1 : 2) <= end &&
      (utf8 ? pool[stop] : pool.readUInt16LE(stop)) === 0)
    const value = decoder.decode(pool.subarray(pos, stop))
    check(value.length === units && !value.includes('\0'))
    return value
  }
}

export function* manifestAttributes(root: Buffer, stringAt: (index: number) => string) {
  // ResXMLTree_attrExt followed by ResXMLTree_attribute records.
  const start = root.readUInt16LE(8)
  const stride = root.readUInt16LE(10)
  const count = root.readUInt16LE(12)
  check(start >= 20 && stride === 20 && count <= 256 && start + count * stride <= root.length)
  for (let i = 0; i < count; i++) {
    const pos = start + i * stride
    yield {
      namespace: root.readUInt32LE(pos), name: stringAt(root.readUInt32LE(pos + 4)),
      raw: root.readUInt32LE(pos + 8), size: root.readUInt16LE(pos + 12),
      type: root.readUInt8(pos + 15), data: root.readUInt32LE(pos + 16),
    }
  }
}

function rootMetadata(root: Buffer, stringAt: (index: number) => string) {
  check(root.readUInt32LE(0) === noIndex && stringAt(root.readUInt32LE(4)) === 'manifest')
  let identifier = ''
  let version = ''
  let code: number | undefined
  let major = 0
  const seen = new Set<string>()
  for (const { namespace, name, raw, size, type, data } of manifestAttributes(root, stringAt)) {
    if (!['package', 'versionName', 'versionCode', 'versionCodeMajor'].includes(name)) continue
    check(!seen.has(name) && size === 8)
    seen.add(name)
    if (name === 'package') {
      check(namespace === noIndex && type === stringType)
      identifier = stringAt(data)
      check(raw === noIndex || stringAt(raw) === identifier)
    } else {
      check(stringAt(namespace) === androidNamespace)
      if (name === 'versionName') {
        // A resource reference is not a readable version. Fall back to the code.
        if (type === stringType) version = stringAt(data)
        else check(type === 0x01 || type === 0x07)
      } else {
        check(type === 0x10 || type === 0x11)
        if (name === 'versionCode') code = data
        else major = data
      }
    }
  }
  check(identifier.length <= 255 && /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/.test(identifier))
  check(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(version) && version.trim() === version)
  if (code === undefined) {
    check(!major)
    return { identifier, version }
  }
  const versionCode = ((BigInt(major) << 32n) | BigInt(code)).toString()
  return { identifier, version, versionCode }
}

type Visit = (element: Buffer, stringAt: (index: number) => string, depth: number, closing: boolean) => void

export function parseManifest(xml: Buffer, visit?: Visit) {
  check(xml.readUInt16LE(0) === 3 && xml.readUInt16LE(2) === 8 && xml.readUInt32LE(4) === xml.length)
  let stringAt: ReturnType<typeof stringPool> | undefined
  let metadata: ReturnType<typeof rootMetadata> | undefined
  let depth = 0
  for (let pos = 8; pos < xml.length;) {
    const type = xml.readUInt16LE(pos)
    const header = xml.readUInt16LE(pos + 2)
    const size = xml.readUInt32LE(pos + 4)
    check(header >= 8 && header <= size && size % 4 === 0 && pos + size <= xml.length)
    if (type === 0x01) { // RES_STRING_POOL_TYPE
      check(pos === 8)
      stringAt = stringPool(xml.subarray(pos, pos + size))
    } else if (type === 0x102) { // RES_XML_START_ELEMENT_TYPE
      check(header >= 16 && size >= header + 20 && !!stringAt)
      if (depth === 0) {
        check(!metadata)
        metadata = rootMetadata(xml.subarray(pos + header, pos + size), stringAt)
      }
      visit?.(xml.subarray(pos + header, pos + size), stringAt, depth, false)
      depth++
    } else if (type === 0x103) { // RES_XML_END_ELEMENT_TYPE
      check(header >= 16 && size >= header + 8 && depth > 0 && !!stringAt)
      depth--
      if (!depth) check(stringAt(xml.readUInt32LE(pos + header + 4)) === 'manifest')
      visit?.(xml.subarray(pos + header, pos + size), stringAt, depth, true)
    }
    pos += size
  }
  check(depth === 0 && !!metadata)
  return metadata
}

export async function readApkMetadata(file: string) {
  const xml = await readPackageEntry(file, name => name === 'AndroidManifest.xml')
  const metadata = parseManifest(xml)
  check(!!metadata.version || !!metadata.versionCode)
  return metadata
}
