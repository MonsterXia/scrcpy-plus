// SPDX-License-Identifier: MIT
import type { AdbSocket } from '@yume-chan/adb'
import { acquireAndroidAdb } from './android'
import { onAndroidDisconnect } from './androidDisconnect'
import { closeAndroidChannel, waitForAndroidOperation } from './androidShell'
import { temporaryPrefix } from './androidTarget'

const maxLineBytes = 64 * 1024

// Cancellation can win even in the same turn that the resource arrives.
// In that case the caller never takes ownership of the returned handle.
async function openOwned<T>(signal: AbortSignal, open: () => Promise<T>, close: (value: T) => Promise<void>) {
  signal.throwIfAborted()
  const opening = open()
  try {
    return await waitForAndroidOperation(signal, () => opening)
  } catch (error) {
    void opening.then(close).catch(() => {})
    throw error
  }
}

function closeSocket(socket: AdbSocket) {
  return closeAndroidChannel(() => socket.close())
}

async function readEvents(
  socket: AdbSocket,
  signal: AbortSignal,
  check: () => void,
  event: (value: unknown) => void,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const line = new Uint8Array(maxLineBytes)
  let used = 0
  const reader = socket.readable.getReader()
  try {
    for (;;) {
      const chunk = await waitForAndroidOperation(signal, () => reader.read())
      check()
      if (chunk.done) {
        if (used) throw Error('Incomplete notification')
        return
      }
      const bytes = chunk.value
      for (let offset = 0; offset < bytes.length;) {
        const newline = bytes.indexOf(10, offset)
        const end = newline === -1 ? bytes.length : newline
        if (used + end - offset > line.length) throw Error('Notification too large')
        line.set(bytes.subarray(offset, end), used)
        used += end - offset
        if (newline === -1) break
        const value: unknown = JSON.parse(decoder.decode(line.subarray(0, used)))
        line.fill(0, 0, used)
        used = 0
        check()
        event(value)
        offset = newline + 1
        // Let adb.disconnected settle before delivering another buffered line.
        if (offset < bytes.length) await Promise.resolve()
      }
    }
  } finally {
    line.fill(0)
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function streamAndroidNotifications(
  target: { key: string; androidAttachment: number; pairing: string },
  hello: { version: 1; code: string; apps: string[]; body: boolean },
  signal: AbortSignal,
  event: (value: unknown) => void,
  disconnected: () => void = () => {},
): Promise<void> {
  try {
    const { key, androidAttachment, pairing } = target
    if (!key.startsWith('android:') || temporaryPrefix(key) || !Number.isSafeInteger(androidAttachment) ||
        androidAttachment < 1 || typeof pairing !== 'string' || !/^[a-f0-9]{8}$/.test(pairing))
      throw Error('Invalid notification target')
    const { version, code, apps, body } = hello
    const message = new TextEncoder().encode(JSON.stringify({ version, code, apps, body }) + '\n')
    if (message.length > maxLineBytes) throw Error('Notification request too large')
    const lease = await openOwned(signal, () => acquireAndroidAdb({ key, androidAttachment }, signal), l => l.release())
    const lost = new AbortController()
    const active = AbortSignal.any([signal, lost.signal])
    const check = () => {
      active.throwIfAborted()
      lease.assertCurrent()
    }
    // Clear the visible inbox before waiting for any transport teardown.
    // EOF, a failed read and ADB loss can all describe the same disconnect.
    const end = () => {
      if (lost.signal.aborted) return
      lost.abort()
      try { disconnected() } catch { /* Cleanup must still run. */ }
    }
    const unsubscribe = onAndroidDisconnect(lease.adb, end)
    try {
      check()
      const address = 'localabstract:scrcpyplus.notifications.v1.' + pairing
      const socket = await openOwned(active, () => lease.adb.createSocket(address), closeSocket)
      try {
        if (lease.verifyAttachment) await waitForAndroidOperation(active, lease.verifyAttachment)
        check()
        const writer = socket.writable.getWriter()
        try {
          await waitForAndroidOperation(active, () => writer.write(message))
        } finally {
          writer.releaseLock()
        }
        check()
        await readEvents(socket, active, check, event)
      } finally {
        end()
        await closeSocket(socket)
      }
    } finally {
      end()
      unsubscribe()
      await lease.release()
    }
  } catch {
    // JSON and transport errors can include the pairing code or notification text.
    throw Error('Android notification stream unavailable')
  }
}
