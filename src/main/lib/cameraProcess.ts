// SPDX-License-Identifier: MIT
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { cameraBytes, type CameraError } from '../../common/virtualCamera'
import type { CameraOutput } from '../automation/virtualCamera'

// Only an administrator-deployed companion. No renderer-supplied path,
// environment override for the executable, PATH search or shell command.
export function cameraPath(platform = process.platform, arch = process.arch, version = release()) {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64') && Number(version.split('.')[0]) >= 22)
    return '/Applications/Scrcpy Plus Camera.app/Contents/MacOS/CameraHost'
  if (platform === 'win32' && arch === 'x64' && Number(version.split('.')[2]) >= 22000 &&
      process.env.ProgramFiles) return join(process.env.ProgramFiles, 'Scrcpy Plus Camera', 'CameraHost.exe')
}

export function cameraAvailability() {
  const file = cameraPath()
  if (!file) return 'unsupported'
  return existsSync(file) ? 'idle' : 'missing'
}

export async function openCamera(signal: AbortSignal, onError: (reason: CameraError) => void) {
  signal.throwIfAborted()
  const file = cameraPath()
  if (!file) throw Error('unsupported')
  return connectCamera(spawn(file, ['--stream'], { windowsHide: true }), signal, onError)
}

const errors: Record<string, CameraError> = { D: 'denied', B: 'busy', M: 'missing', U: 'unsupported', E: 'failed' }

// stdin is a sequence of fixed-size RGBA frames; EOF revokes consent. The
// native writer acknowledges readiness, each accepted frame and final clear.
export async function connectCamera(child: ChildProcessWithoutNullStreams, signal: AbortSignal,
  onError: (reason: CameraError) => void): Promise<CameraOutput> {
  const closed = Promise.withResolvers<boolean>()
  const ready = Promise.withResolvers<void>()
  let ack: typeof ready | undefined
  let started = false, stopping = false, exited = false
  let remaining: string | undefined
  let failure: CameraError | undefined
  let timer: NodeJS.Timeout
  function deadline(timeout: number) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!stopping) fail('failed')
      else if (!exited) child.kill()
    }, timeout)
  }
  function end() {
    if (stopping) return
    stopping = true
    // EOF can race with the native startup or a pending write. Only accept
    // the outstanding reply (if any) followed by one final clear.
    // A native error is itself terminal, emitted after cleanup instead of C.
    remaining = failure ? '' : !started ? 'RC' : ack ? 'AC' : 'C'
    ready.reject(signal.reason)
    ack?.reject(Error('cancelled'))
    child.stdin.end()
    deadline(2000)
  }
  function fail(reason: CameraError) {
    if (failure || stopping) return
    failure = reason
    ready.reject(Error(reason))
    ack?.reject(Error(reason))
    end()
    if (started) onError(reason)
  }
  child.stderr.resume()
  child.on('error', error => fail((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'failed'))
  child.stdin.on('error', () => fail('failed'))
  child.stdout.on('error', () => fail('failed'))
  child.stdout.on('data', (data: Buffer) => {
    for (const byte of data) {
      const code = String.fromCharCode(byte)
      if (stopping) {
        remaining = remaining?.startsWith(code) ? remaining.slice(1) : undefined
      } else if (code === 'R' && !started) {
        clearTimeout(timer)
        started = true
        ready.resolve()
      } else if (code === 'A' && ack) {
        clearTimeout(timer)
        ack.resolve()
        ack = undefined
      } else fail(errors[code] ?? 'failed')
    }
  })
  child.once('close', code => {
    exited = true
    fail('failed')
    signal.removeEventListener('abort', end)
    clearTimeout(timer)
    // Spawn failure has no child to clean up. A helper that reports a
    // terminal error normally exits with 1, never a crash or forced kill.
    const expectedExit = code === 0 || (!!failure && code === 1)
    closed.resolve(child.pid === undefined || (expectedExit && remaining === ''))
  })
  deadline(15000)
  signal.addEventListener('abort', end, { once: true })
  if (signal.aborted) end()
  async function confirmClose() {
    if (!await closed.promise) throw Error('Camera cleanup unconfirmed')
  }
  try { await ready.promise }
  catch (error) { await confirmClose(); throw error }
  return {
    async write(rgba) {
      if (stopping || ack || rgba.byteLength !== cameraBytes) throw Error('failed')
      const pending = ack = Promise.withResolvers<void>()
      deadline(1000)
      child.stdin.write(rgba)
      await pending.promise
    },
    async close() {
      end()
      await confirmClose()
    },
  }
}
