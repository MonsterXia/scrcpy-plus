import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, open, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { CancellationError, type CancellationToken, type ProgressInfo, type UpdateFileInfo } from 'builder-util-runtime'
import type { AppUpdater } from 'electron-updater'
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider'
import type { UpdateDownload } from 'common/types'

interface DownloadOptions {
  url: URL
  destination: string
  size: number
  sha512: string
  token: CancellationToken
  fetch: (url: string, init: RequestInit) => Promise<Response>
  onProgress?: (progress: ProgressInfo & UpdateDownload) => void
  partSize?: number
  idleMs?: number
  waitingMs?: number
  tickMs?: number
  retryDelayMs?: number
}

interface Part {
  path: string
  start: number
  end: number
  written: number
}

class InvalidResponse extends Error {}

// electron-updater clears pending/ on failure. Keep only this asset's ranges
// alongside it. File lengths are the checkpoints, including incomplete ranges.
async function prepareParts(directory: string, key: string, size: number, partSize: number) {
  const folder = join(directory, key)
  await mkdir(folder, { recursive: true })
  for (const name of await readdir(directory)) {
    if (name !== key && /^[a-f0-9]{64}$/.test(name)) await rm(join(directory, name), { recursive: true, force: true })
  }
  const parts: Part[] = []
  for (let start = 0; start < size; start += partSize) {
    const path = join(folder, `${start}.part`)
    const end = Math.min(start + partSize, size) - 1
    const file = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (file && (!file.isFile() || file.nlink !== 1 || file.size > end - start + 1)) {
      await rm(path)
      parts.push({ path, start, end, written: 0 })
    } else parts.push({ path, start, end, written: file?.size ?? 0 })
  }
  return parts
}

async function savePart(part: Part, end: number, body: ReadableStream<Uint8Array>, signal: AbortSignal, record: (bytes: number) => void) {
  const handle = await open(part.path, part.written ? 'a' : 'w')
  try {
    const reader = body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (part.start + part.written + value.length > end + 1) throw new InvalidResponse('Invalid update part size')
      await handle.writeFile(value)
      part.written += value.length
      record(value.length)
    }
    if (part.start + part.written !== end + 1) throw new Error('Incomplete update range')
  } finally {
    await handle.close()
  }
}

async function assembleParts(parts: Part[], { destination, size, sha512 }: DownloadOptions, signal: AbortSignal) {
  const hash = createHash('sha512')
  let length = 0
  async function* assemble() {
    for (const part of parts) {
      for await (const chunk of createReadStream(part.path, { signal })) {
        hash.update(chunk)
        length += chunk.length
        yield chunk
      }
    }
  }
  await pipeline(assemble(), createWriteStream(destination, { flags: 'wx' }), { signal })
  return length === size && hash.digest('base64') === sha512
}

export async function downloadSegments(options: DownloadOptions) {
  const {
    url, destination, size, sha512, token, onProgress, idleMs = 15000, waitingMs = 4000,
    retryDelayMs = 1000, tickMs = 500, partSize = Math.max(4 * 1024 * 1024, Math.ceil(size / 1024)),
  } = options
  const directory = join(dirname(dirname(destination)), 'segments-v1')
  const key = createHash('sha256').update(JSON.stringify([url.href, size, sha512, partSize])).digest('hex')
  const parts = await prepareParts(directory, key, size, partSize)
  const stop = new AbortController()
  const { signal } = stop
  const cancel = () => stop.abort(new CancellationError())
  if (token.cancelled) cancel()
  else token.once('cancel', cancel)

  let transferred = parts.reduce((sum, part) => sum + part.written, 0)
  let lastWrite = performance.now()
  let lastTick = lastWrite
  let received = 0
  let retries = 0
  function report(phase?: UpdateDownload['phase']) {
    const now = performance.now()
    const delta = received
    const bytesPerSecond = Math.round(delta * 1000 / Math.max(1, now - lastTick))
    lastTick = now
    received = 0
    onProgress?.({
      total: size, transferred, delta, percent: 100 * transferred / size, bytesPerSecond,
      phase: phase ?? (retries ? 'retrying' : now - lastWrite >= waitingMs ? 'waiting' : 'downloading'),
    })
  }

  const pending = parts.filter(part => part.start + part.written <= part.end)
  const workers: Promise<void>[] = []
  let started = false
  async function request(part: Part, retry: boolean) {
    const start = part.start + part.written
    let end = retry ? Math.min(part.end, start + 512 * 1024 - 1) : part.end
    const timeout = new AbortController()
    const requestSignal = AbortSignal.any([signal, timeout.signal])
    const timer = setTimeout(() => timeout.abort(new Error('Update download timeout')), idleMs)
    try {
      const response = await options.fetch(url.href, {
        signal: requestSignal, headers: { Range: `bytes=${start}-${end}` }, credentials: 'omit', cache: 'no-store',
      })
      requestSignal.throwIfAborted()
      if (response.status === 200 && !workers.length) {
        // A proxy may ignore Range. Never append a full reply to a checkpoint.
        await rm(join(directory, key, 'whole.part'), { force: true })
        Object.assign(part, { path: join(directory, key, 'whole.part'), start: 0, end: size - 1, written: 0 })
        end = part.end
        pending.length = 0
        parts.splice(0, parts.length, part)
        transferred = 0
        received = 0
      } else if (response.status === 206) {
        if (response.headers.get('content-range') !== `bytes ${start}-${end}/${size}`) {
          throw new InvalidResponse('Invalid update Content-Range')
        }
      } else if (response.status >= 500 || [408, 429].includes(response.status)) {
        throw new Error(`Update temporarily unavailable (HTTP ${response.status})`)
      } else throw new InvalidResponse(`Unexpected update response (HTTP ${response.status})`)
      const length = response.headers.get('content-length')
      if (!response.body || (length !== null && Number(length) !== end - part.start + 1 - part.written)) {
        throw new InvalidResponse('Invalid update response length')
      }
      // Start peers only once the first response confirms Range support.
      if (!started && response.status === 206) {
        started = true
        for (let i = 1; i < 4 && pending.length; i++) {
          workers.push(worker().catch(error => stop.abort(error)))
        }
      }
      await savePart(part, end, response.body, requestSignal, bytes => {
        transferred += bytes
        received += bytes
        lastWrite = performance.now()
        timer.refresh()
      })
    } catch (error) {
      if (timeout.signal.aborted) throw timeout.signal.reason
      throw error
    } finally {
      clearTimeout(timer)
      timeout.abort()
    }
  }

  async function download(part: Part) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      try {
        // Keep large requests on healthy connections. On retry, fetch the
        // remaining part in smaller ranges so each successful write survives.
        do { await request(part, attempt > 0) } while (part.start + part.written <= part.end)
        return
      } catch (error) {
        signal.throwIfAborted()
        // A filesystem failure can leave a short write. Only retry network faults here.
        const diskError = (error as NodeJS.ErrnoException).syscall
        if (diskError || error instanceof InvalidResponse || String(error).includes('ERR_BLOCKED_BY_CLIENT')) throw error
        // The stream can reset after its final bytes were written but before EOF.
        // A complete part needs only the usual whole-file size and SHA-512 checks.
        if (part.start + part.written === part.end + 1) return
        if (attempt >= 3) throw error
        // A slow initial range must not monopolize the next connection.
        if (!started && pending.length) {
          pending.push(part)
          part = pending.shift()!
        }
        retries++
        report('retrying')
        try { await delay(retryDelayMs * 2 ** attempt, undefined, { signal }) }
        finally { retries-- }
      }
    }
  }

  async function worker() {
    while (pending.length) await download(pending.shift()!)
  }

  const timer = setInterval(() => report(), tickMs)
  try {
    signal.throwIfAborted()
    report()
    await worker()
    await Promise.all(workers)
    signal.throwIfAborted()
    clearInterval(timer)
    report('verifying')
    const valid = await assembleParts(parts, options, signal)
    signal.throwIfAborted()
    await rm(join(directory, key), { recursive: true, force: true })
    if (!valid) throw new Error('Update size or SHA-512 mismatch')
    signal.throwIfAborted()
    return destination
  } catch (error) {
    stop.abort(error)
    await Promise.all(workers)
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') await rm(destination, { force: true })
    throw signal.reason
  } finally {
    clearInterval(timer)
    token.off('cancel', cancel)
  }
}

// Only replace the transport of the selected asset for this serialized call.
// The updater still owns cache hits, platform signature checks and installation.
export async function downloadInstaller(updater: AppUpdater, executor: ProviderRuntimeOptions['executor'],
  installer: UpdateFileInfo, token: CancellationToken) {
  const original = executor.download
  executor.download = (url, destination, options) => {
    if (options.cancellationToken !== token) return original.call(executor, url, destination, options)
    if (options.sha512 !== installer.sha512 || !installer.size || !url.pathname.endsWith('/' + installer.url.replaceAll(' ', '-'))) {
      throw new Error('Unexpected update installer')
    }
    return downloadSegments({
      url, destination, size: installer.size, sha512: installer.sha512, token, onProgress: options.onProgress,
      fetch: (input, init) => updater.netSession.fetch(input, init),
    })
  }
  try { return await updater.downloadUpdate(token) }
  finally { executor.download = original }
}
