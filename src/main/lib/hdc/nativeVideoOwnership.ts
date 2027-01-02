import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

export interface NativeOwner {
  name: string
  hostPid: number
  devicePid: string
  started: string
  port?: number
}
const namePattern = /^scrcpy_harmony_[a-f0-9]{16}\.so$/
const recovering = new Map<string, Promise<void>>()
function alive(pid: number) {
  try { process.kill(pid, 0); return true }
  catch (error) {
    // Access denied or an unknown OS error is not proof of a dead owner.
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}
function validate(value: NativeOwner, name: string) {
  if (!value || value.name !== name || !namePattern.test(value.name) ||
    !Number.isSafeInteger(value.hostPid) || value.hostPid <= 0 ||
    !/^[1-9]\d*$/.test(value.devicePid) || !/^\d+$/.test(value.started) ||
    (value.port !== undefined && (!Number.isInteger(value.port) || value.port < 1 || value.port > 65535))) {
    throw new Error('Invalid native ownership record')
  }
}

// Windows can complete two moves of the same open file to different PID paths.
// Reserve one pipe name for the claim only. It carries no data and the OS
// releases it even if the claimant exits before publishing its PID.
async function windowsClaimLock(source: string) {
  const canonical = await realpath(source).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!canonical) return
  const key = createHash('sha256').update(canonical.toLowerCase()).digest('hex')
  const lock = createServer(socket => socket.destroy())
  try {
    lock.listen({ path: `\\\\.\\pipe\\scrcpy-plus-video-${key}`, exclusive: true })
    await once(lock, 'listening')
    return lock
  } catch (error) {
    lock.close()
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
  }
}

// A durable per-device journal, never inferred from a remote filename alone.
export class NativeVideoOwnership {
  constructor(private directory: string) {}
  private file(name: string) { return path.join(this.directory, `${name}.${process.pid}.json`) }
  async save(identity: Omit<NativeOwner, 'hostPid'>) {
    const value = { ...identity, hostPid: process.pid }
    validate(value, value.name)
    await mkdir(this.directory, { recursive: true })
    const temporary = this.file(value.name) + `.${randomBytes(8).toString('hex')}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
      await rename(temporary, this.file(value.name))
    } finally { await rm(temporary, { force: true }) }
  }
  async clear(name: string) {
    if (!namePattern.test(name)) throw new Error('Invalid native ownership record name')
    await rm(this.file(name), { force: true })
  }
  async hasRecords({ excludeLocal = false } = {}) {
    let files: string[]
    try { files = await readdir(this.directory) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error }
    for (const file of files) {
      const match = /^(scrcpy_harmony_[a-f0-9]{16}\.so)\.([1-9]\d*)\.json$/.exec(file)
      if (!match) continue
      if (!excludeLocal || Number(match[2]) !== process.pid) return true
      let contents: string
      try { contents = await readFile(path.join(this.directory, file), 'utf8') }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error }
      try {
        const owner = JSON.parse(contents)
        validate(owner, match[1])
        if (owner.hostPid !== process.pid) return true
      } catch { return true }
    }
    return false
  }
  recover(cleanup: (owner: NativeOwner) => Promise<void>): Promise<void> {
    const pending = recovering.get(this.directory)
    if (pending) return pending
    const task = this.recoverRecords(cleanup).finally(() => {
      if (recovering.get(this.directory) === task) recovering.delete(this.directory)
    })
    recovering.set(this.directory, task)
    return task
  }
  private async recoverRecords(cleanup: (owner: NativeOwner) => Promise<void>) {
    let files: string[]
    try { files = await readdir(this.directory) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error }
    for (const file of files) {
      const match = /^(scrcpy_harmony_[a-f0-9]{16}\.so)\.([1-9]\d*)\.json$/.exec(file)
      if (!match) continue
      const claimant = Number(match[2])
      if (claimant !== process.pid && alive(claimant)) continue
      const record = await this.claim(path.join(this.directory, file), match[1], claimant)
      if (!record) continue
      await cleanup(record.owner)
      await rm(record.claimed)
    }
  }
  private async claim(source: string, name: string, claimant: number) {
    const lock = process.platform === 'win32' ? await windowsClaimLock(source) : undefined
    if (process.platform === 'win32' && !lock) return
    try {
      const contents = await readFile(source, 'utf8')
      let owner: NativeOwner
      try { owner = JSON.parse(contents); validate(owner, name) }
      catch {
        // Preserve corrupt data for diagnosis, never use it to authorize device
        // cleanup and never let it prevent processing other valid sessions.
        await rename(source, source + `.${randomBytes(8).toString('hex')}.invalid`)
        console.warn('Invalid native ownership record quarantined')
        return
      }
      if (alive(owner.hostPid)) return
      // A retry can carry a different PID in its filename. It may have been
      // reused since the initial directory scan.
      if (claimant !== owner.hostPid && claimant !== process.pid && alive(claimant)) return
      const claimed = this.file(owner.name)
      if (source !== claimed) await rename(source, claimed)
      return { owner, claimed }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    } finally {
      lock?.close()
    }
  }
}
