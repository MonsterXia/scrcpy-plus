// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, type FileHandle } from 'node:fs/promises'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setImmediate } from 'node:timers/promises'
import { crc32, createInflateRaw } from 'node:zlib'

const MiB = 1024 * 1024
const chunkSize = 64 * 1024

interface Member {
  path: string
  flags: number
  method: number
  checksum: number
  compressed: number
  size: number
  offset: number
}

export interface ScannedEntry {
  path: string
  size: number
  compressed: number
  digest: string
  bytes?: Buffer
}

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid or unsupported package archive')
}

function limit(valid: boolean) {
  if (!valid) throw new Error('limit')
}

type Read = (position: number, length: number) => Promise<Buffer>

function reader(handle: FileHandle, signal: AbortSignal): Read {
  return async (position, length) => {
    signal.throwIfAborted()
    const data = Buffer.alloc(length)
    for (let pos = 0; pos < length;) {
      const { bytesRead } = await handle.read(data, pos, Math.min(chunkSize, length - pos), position + pos)
      signal.throwIfAborted()
      check(bytesRead > 0)
      pos += bytesRead
    }
    return data
  }
}

// ZIP32, single disk. Member names are display data only, never filesystem paths.
async function directory(read: Read, length: number, signal: AbortSignal) {
  const tailStart = Math.max(0, length - 22 - 0xffff)
  const tail = await read(tailStart, length - tailStart)
  let end = tail.length - 22
  while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 ||
    end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--
  check(end >= 0 && tail.readUInt32LE(end + 4) === 0)
  const count = tail.readUInt16LE(end + 10)
  const size = tail.readUInt32LE(end + 12)
  const start = tail.readUInt32LE(end + 16)
  limit(count <= 30000 && size <= 16 * MiB)
  check(count > 0 && count === tail.readUInt16LE(end + 8) && start + size === tailStart + end)
  const data = await read(start, size)
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const paths = new Set<string>()
  const members: Member[] = []
  let pos = 0
  let total = 0
  let names = 0
  for (let i = 0; i < count; i++) {
    if (i % 256 === 0) {
      await setImmediate()
      signal.throwIfAborted()
    }
    check(pos + 46 <= size && data.readUInt32LE(pos) === 0x02014b50 && data.readUInt16LE(pos + 34) === 0)
    const flags = data.readUInt16LE(pos + 8)
    const method = data.readUInt16LE(pos + 10)
    const checksum = data.readUInt32LE(pos + 16)
    const compressed = data.readUInt32LE(pos + 20)
    const unpacked = data.readUInt32LE(pos + 24)
    const nameLength = data.readUInt16LE(pos + 28)
    const offset = data.readUInt32LE(pos + 42)
    const nameEnd = pos + 46 + nameLength
    const next = nameEnd + data.readUInt16LE(pos + 30) + data.readUInt16LE(pos + 32)
    total += unpacked
    names += nameLength
    limit(unpacked <= 1024 * MiB && total <= 2048 * MiB && nameLength <= 1024 && names <= 4 * MiB)
    check(next <= size && offset + 30 + nameLength + compressed <= start &&
      !(flags & ~0x080e) && (method === 8 || (method === 0 && compressed === unpacked)))
    const path = decoder.decode(data.subarray(pos + 46, nameEnd))
    const key = path.endsWith('/') ? path.slice(0, -1) : path
    check(!/[\\\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path) && !/^[A-Za-z]:/.test(path) &&
      key.split('/').every(part => !!part && part !== '.' && part !== '..') &&
      !paths.has(key) && (path === key || unpacked === 0))
    paths.add(key)
    members.push({ path, flags, method, checksum, compressed, size: unpacked, offset })
    pos = next
  }
  check(pos === size)
  return { members: members.sort((a, b) => a.offset - b.offset), start }
}

// Check local records in physical order. Gaps may contain APK signing blocks.
async function bodyOffset(read: Read, member: Member, boundary: number) {
  const { offset, flags, method, checksum, compressed, size } = member
  check(offset + 30 <= boundary)
  const header = await read(offset, 30)
  const nameLength = header.readUInt16LE(26)
  const body = offset + 30 + nameLength + header.readUInt16LE(28)
  const end = body + compressed
  const name = Buffer.from(member.path)
  check(header.readUInt32LE(0) === 0x04034b50 && header.readUInt16LE(6) === flags &&
    header.readUInt16LE(8) === method && end <= boundary && nameLength === name.length &&
    (await read(offset + 30, nameLength)).equals(name))
  const expected = [checksum, compressed, size]
  check(expected.every((value, i) => {
    const field = header.readUInt32LE(14 + i * 4)
    return field === value || (!!(flags & 8) && field === 0)
  }))
  if (flags & 8) {
    // Streaming ZIP writers may omit the optional descriptor signature.
    check(end + 12 <= boundary)
    const descriptor = await read(end, Math.min(16, boundary - end))
    const matches = (start: number) => expected.every((value, i) => descriptor.readUInt32LE(start + i * 4) === value)
    check(matches(0) || (descriptor.length === 16 && descriptor.readUInt32LE(0) === 0x08074b50 && matches(4)))
  }
  return body
}

async function scanMember(read: Read, member: Member, body: number, keep: number, signal: AbortSignal) {
  const { path, size, compressed } = member
  const hash = createHash('sha256')
  const bytes = keep ? Buffer.alloc(keep) : undefined
  let checksum = 0
  let length = 0
  function consume(chunk: Buffer) {
    signal.throwIfAborted()
    check(length + chunk.length <= size)
    if (bytes && length < keep) chunk.copy(bytes, length, 0, Math.min(chunk.length, keep - length))
    hash.update(chunk)
    checksum = crc32(chunk, checksum)
    length += chunk.length
  }
  async function* chunks() {
    for (let pos = 0; pos < compressed; pos += chunkSize)
      yield await read(body + pos, Math.min(chunkSize, compressed - pos))
  }
  if (member.method === 8) {
    const inflate = createInflateRaw({ chunkSize })
    const sink = new Writable({
      write(chunk, _, done) {
        try {
          consume(chunk)
          done()
        } catch (error) {
          done(error as Error)
        }
      },
    })
    await pipeline(chunks(), inflate, sink, { signal })
    check(inflate.bytesWritten === compressed)
  } else {
    for await (const chunk of chunks()) consume(chunk)
  }
  check(length === size && checksum === member.checksum)
  return { path, size, compressed, digest: hash.digest('hex'), ...(bytes && { bytes }) }
}

// Capture only requested metadata prefixes. Large files are hashed in sequence
// with bounded inflight data and no extraction, temporary files or subprocess.
export async function scanArchive(file: string, signal: AbortSignal, capture: (path: string, size: number) => number) {
  signal.throwIfAborted()
  check(!/^[\\/]{2}/.test(file))
  const initial = await lstat(file)
  check(initial.isFile())
  signal.throwIfAborted()
  // On POSIX, a replacement FIFO or symbolic link must not block the scan
  // or redirect the read between lstat and open.
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
  try {
    const stat = await handle.stat()
    check(stat.isFile() && stat.dev === initial.dev && stat.ino === initial.ino && stat.size >= 22)
    limit(stat.size <= 2048 * MiB)
    const read = reader(handle, signal)
    const { members, start } = await directory(read, stat.size, signal)
    const entries: ScannedEntry[] = []
    let kept = 0
    for (const [i, member] of members.entries()) {
      const body = await bodyOffset(read, member, members[i + 1]?.offset ?? start)
      const isDirectory = member.path.endsWith('/')
      const requested = isDirectory ? 0 : capture(member.path, member.size)
      signal.throwIfAborted()
      check(Number.isSafeInteger(requested) && requested >= 0)
      const keep = Math.min(member.size, requested)
      kept += keep
      limit(kept <= 64 * MiB)
      const entry = await scanMember(read, member, body, keep, signal)
      if (!isDirectory) entries.push(entry)
    }
    const after = await handle.stat()
    signal.throwIfAborted()
    check(entries.length > 0 && stat.size === after.size && stat.mtimeMs === after.mtimeMs && stat.ctimeMs === after.ctimeMs)
    return { size: stat.size, entries }
  } finally {
    await handle.close()
  }
}
