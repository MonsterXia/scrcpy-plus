// SPDX-License-Identifier: MIT
// Tiny unsigned archives built from scratch. No executable or device data.
const { crc32, deflateRawSync } = require('node:zlib')

function createZip(entries, { stored = false, descriptor = false } = {}) {
  const files = []
  const directory = []
  let offset = 0
  for (const [name, bytes] of entries) {
    const filename = Buffer.from(name)
    const body = stored ? bytes : deflateRawSync(bytes)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(descriptor ? 8 : 0, 6)
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt32LE(crc32(bytes), 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(filename.length, 26)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    record.writeUInt16LE(20, 4)
    local.copy(record, 6, 4, 30)
    record.writeUInt32LE(offset, 42)
    directory.push(record, filename)
    const trailer = descriptor ? Buffer.from(local.subarray(14, 26)) : Buffer.alloc(0)
    if (descriptor) local.fill(0, 14, 26)
    files.push(local, filename, body, trailer)
    offset += local.length + filename.length + body.length + trailer.length
  }
  const catalog = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(catalog.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, catalog, end])
}

const u16 = n => Buffer.from([n, n >>> 8])
const u32 = n => Buffer.from([n, n >>> 8, n >>> 16, n >>> 24])
const length8 = n => n < 128 ? Buffer.from([n]) : Buffer.from([0x80 | n >>> 8, n])
const join = (...parts) => Buffer.concat(parts)
function chunk(type, header, ...parts) {
  const body = join(header, ...parts)
  return join(u16(type), u16(8 + header.length), u32(8 + body.length), body)
}

function createManifest(identifier, version, {
  utf8 = true, code, major, reference, duplicate, raw = identifier, namespace = -1,
} = {}) {
  const strings = [
    'versionCode', 'versionName', 'versionCodeMajor', 'manifest', 'package', 'android',
    'http://schemas.android.com/apk/res/android', identifier, version || '', raw,
  ]
  let size = 0
  const offsets = []
  const encoded = strings.map(value => {
    const bytes = Buffer.from(value, utf8 ? 'utf8' : 'utf16le')
    const record = utf8
      ? join(length8(value.length), length8(bytes.length), bytes, Buffer.alloc(1))
      : join(u16(value.length), bytes, u16(0))
    offsets.push(u32(size))
    size += record.length
    return record
  })
  const pool = chunk(1,
    join(u32(strings.length), u32(0), u32(utf8 ? 0x100 : 0), u32(28 + strings.length * 4), u32(0)),
    ...offsets, ...encoded, Buffer.alloc((4 - size % 4) % 4))
  const node = join(u32(1), u32(-1))
  const attribute = (ns, name, type, data, rawIndex = -1) =>
    join(u32(ns), u32(name), u32(rawIndex), u16(8), Buffer.from([0, type]), u32(data))
  const attributes = []
  if (code !== undefined) attributes.push(attribute(6, 0, 0x10, code))
  if (reference) attributes.push(attribute(6, 1, 1, 0x7f010001))
  else if (version !== undefined) attributes.push(attribute(6, 1, 3, 8))
  if (major !== undefined) attributes.push(attribute(6, 2, 0x10, major))
  attributes.push(attribute(namespace, 4, 3, 7, 9))
  if (duplicate) attributes.push(attribute(-1, 4, 3, 7))
  const root = join(u32(-1), u32(3))
  return chunk(3, Buffer.alloc(0), pool,
    chunk(0x180, Buffer.alloc(0), u32(0x0101021b), u32(0x0101021c), u32(0x01010576)),
    chunk(0x100, node, u32(5), u32(6)),
    chunk(0x102, node, root, u16(20), u16(20), u16(attributes.length), Buffer.alloc(6), ...attributes),
    chunk(0x103, node, root),
    chunk(0x101, node, u32(5), u32(6)))
}

function createApk(identifier, version, options) {
  return createZip([['AndroidManifest.xml', createManifest(identifier, version, options)]], options)
}
module.exports = { createZip, createManifest, createApk }
