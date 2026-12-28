// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { lstat, open, rename, rm, type FileHandle } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join } from 'node:path'

type HeaderPatch = { offset: number, bytes: Uint8Array }

function validChunk(bytes: Uint8Array) {
  return bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.buffer.byteLength <= 8 * 1024 * 1024
}

// A long recording gives another application time to create or edit the
// destination after the picker confirmed it.
async function fileVersion(destination: string) {
  try {
    const stat = await lstat(destination, { bigint: true })
    if (!stat.isFile()) throw Error('Invalid recording destination')
    return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join('/')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

// One acknowledged write at a time. Only a fully synced recording replaces
// the destination the user confirmed in the native save dialog.
export class MergedVideoFile {
  private size = 0
  private pending?: Promise<void>
  private ending?: Promise<boolean>
  private cancelled = false

  private constructor(private destination: string, private version: string | undefined,
    private temporary: string, private file: FileHandle) {}

  static async open(destination: string) {
    if (!isAbsolute(destination) || extname(destination).toLowerCase() !== '.webm')
      throw Error('Invalid recording destination')
    const temporary = join(dirname(destination), `.merged-${randomUUID()}.tmp`)
    const version = await fileVersion(destination)
    return new MergedVideoFile(destination, version, temporary, await open(temporary, 'wx', 0o600))
  }

  async append(chunk: Uint8Array) {
    if (this.pending || this.ending) throw Error('Recording busy or closed')
    try {
      if (!validChunk(chunk)) throw Error('Invalid recording chunk')
      this.pending = this.file.writeFile(chunk)
      await this.pending
      this.size += chunk.byteLength
    } catch (error) {
      await this.cancel()
      throw error
    } finally {
      this.pending = undefined
    }
  }

  async finish(patch?: HeaderPatch) {
    this.ending ??= this.complete(patch)
    if (!await this.ending) throw Error('Recording empty or cancelled')
  }

  async cancel() {
    this.cancelled = true
    this.ending ??= this.complete()
    await this.ending
  }

  private async complete(patch?: HeaderPatch) {
    let saved = false
    try {
      try {
        // append reports the original write error. A racing finish must never
        // publish the partial file, even when earlier writes succeeded.
        await this.pending?.catch(() => { this.cancelled = true })
        if (this.cancelled || !this.size) return false
        if (patch) {
          const { offset, bytes } = patch
          if (!Number.isSafeInteger(offset) || offset < 0 || !validChunk(bytes) || offset + bytes.byteLength > this.size)
            throw Error('Invalid recording header patch')
          const { bytesWritten } = await this.file.write(bytes, 0, bytes.byteLength, offset)
          if (bytesWritten !== bytes.byteLength) throw Error('Incomplete recording header')
        }
        await this.file.sync()
      } finally {
        await this.file.close()
      }
      if (await fileVersion(this.destination) !== this.version) throw Error('Recording destination changed')
      if (this.cancelled) return false
      await rename(this.temporary, this.destination)
      saved = true
      return true
    } finally {
      if (!saved) await rm(this.temporary, { force: true })
    }
  }
}
