// SPDX-License-Identifier: MIT
const { crc32, deflateRawSync } = require('node:zlib')

// Each tuple contains a path, source bytes and optional ZIP writer settings.
function zip(entries) {
  const records = []
  const directory = []
  let position = 0
  for (const [path, input, { deflate = false, descriptor = false } = {}] of entries) {
    const name = Buffer.from(path)
    const data = Buffer.from(input)
    const body = deflate ? deflateRawSync(data) : data
    const fields = Buffer.alloc(12)
    fields.writeUInt32LE(crc32(data))
    fields.writeUInt32LE(body.length, 4)
    fields.writeUInt32LE(data.length, 8)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800 | (descriptor ? 8 : 0), 6)
    local.writeUInt16LE(deflate ? 8 : 0, 8)
    if (!descriptor) fields.copy(local, 14)
    local.writeUInt16LE(name.length, 26)
    const trailer = !descriptor ? Buffer.alloc(0) : descriptor === 'unsigned' ? fields :
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x07, 0x08]), fields])
    records.push(local, name, body, trailer)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(20, 4)
    local.copy(central, 6, 4, 30)
    fields.copy(central, 16)
    central.writeUInt32LE(position, 42)
    directory.push(central, name)
    position += local.length + name.length + body.length + trailer.length
  }
  const catalog = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(catalog.length, 12)
  end.writeUInt32LE(position, 16)
  return Buffer.concat([...records, catalog, end])
}

module.exports = { zip }
