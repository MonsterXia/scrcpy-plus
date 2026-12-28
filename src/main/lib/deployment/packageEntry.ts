// SPDX-License-Identifier: MIT
import { open } from 'node:fs/promises'
import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'

const inflate = promisify(inflateRaw)
const maxDirectory = 16 * 1024 * 1024
const maxEntry = 4 * 1024 * 1024

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid or unsupported package archive')
}

// ZIP32 only. Read exactly one metadata member without extracting the app or
// using archive paths on disk. APK signing blocks can precede the directory.
export async function readPackageEntry(file: string, matches: (name: string) => boolean) {
  const handle = await open(file, 'r')
  try {
    const stat = await handle.stat()
    check(stat.isFile() && stat.size >= 22 && stat.size <= 0xffffffff)
    async function read(position: number, length: number) {
      const data = Buffer.alloc(length)
      const { bytesRead } = await handle.read(data, 0, length, position)
      check(bytesRead === length)
      return data
    }

    // End of central directory plus a possible 16-bit comment.
    const tailStart = Math.max(0, stat.size - 22 - 0xffff)
    const tail = await read(tailStart, stat.size - tailStart)
    let end = tail.length - 22
    while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 ||
      end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--
    check(end >= 0 && tail.readUInt32LE(end + 4) === 0)
    const count = tail.readUInt16LE(end + 10)
    const size = tail.readUInt32LE(end + 12)
    const start = tail.readUInt32LE(end + 16)
    check(count < 0xffff && count === tail.readUInt16LE(end + 8) &&
      size <= maxDirectory && start + size === tailStart + end)
    const directory = await read(start, size)
    let entry: Buffer | undefined
    let offset = 0
    for (let i = 0; i < count; i++) {
      check(offset + 46 <= size && directory.readUInt32LE(offset) === 0x02014b50)
      const nameEnd = offset + 46 + directory.readUInt16LE(offset + 28)
      const next = nameEnd + directory.readUInt16LE(offset + 30) + directory.readUInt16LE(offset + 32)
      check(next <= size)
      if (matches(directory.toString('utf8', offset + 46, nameEnd))) {
        check(!entry)
        entry = directory.subarray(offset, nameEnd)
      }
      offset = next
    }
    check(offset === size && !!entry)

    const flags = entry.readUInt16LE(8)
    const method = entry.readUInt16LE(10)
    const checksum = entry.readUInt32LE(16)
    const compressed = entry.readUInt32LE(20)
    const length = entry.readUInt32LE(24)
    const local = entry.readUInt32LE(42)
    check(!(flags & 1) && (method === 0 || method === 8) &&
      compressed <= maxEntry && length > 0 && length <= maxEntry &&
      entry.readUInt16LE(34) === 0 && local + 30 <= start)
    const header = await read(local, 30)
    const nameLength = header.readUInt16LE(26)
    const body = local + 30 + nameLength + header.readUInt16LE(28)
    check(header.readUInt32LE(0) === 0x04034b50 && header.readUInt16LE(6) === flags &&
      header.readUInt16LE(8) === method && body + compressed <= start &&
      (await read(local + 30, nameLength)).equals(entry.subarray(46)))
    // With a data descriptor (bit 3), only the directory has the final sizes.
    if (!(flags & 8)) check(header.readUInt32LE(14) === checksum &&
      header.readUInt32LE(18) === compressed && header.readUInt32LE(22) === length)
    const bytes = await read(body, compressed)
    const result = method === 8 ? await inflate(bytes, { maxOutputLength: length }) : bytes
    check(result.length === length && crc32(result) === checksum)
    return result
  } finally {
    await handle.close()
  }
}
