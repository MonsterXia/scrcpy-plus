import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { ReadableStream } from '@yume-chan/stream-extra'
import type { Adb } from '@yume-chan/adb'
import { resolveResources } from 'share/main/lib/util'
import { closeAndroidChannel, readAndroidShellOutput, waitForAndroidOperation } from './androidShell'

export type Selection = { status: 'text'; value: string } | { status: 'empty' | 'unavailable' | 'unsupported' }

export function decodeSelection(output: Buffer): Selection {
  // A channel can close mid-line even at a valid base64 boundary.
  if (output.at(-1) !== 10) return { status: 'unavailable' }
  const lines = output.toString('utf8').split(/\r?\n/).filter(line => line.startsWith('SCRCPY_WORKSPACE_SELECTION '))
  if (lines.length === 1) {
    const result = lines[0].slice('SCRCPY_WORKSPACE_SELECTION '.length)
    if (result === 'empty' || result === 'unsupported') return { status: result }
    if (result.startsWith('text ')) {
      const payload = result.slice(5)
      const bytes = Buffer.from(payload, 'base64')
      if (bytes.length > 0 && bytes.length <= 65536 && bytes.toString('base64') === payload) {
        const value = bytes.toString('utf8')
        if (!value.includes('\0') && bytes.equals(Buffer.from(value))) return { status: 'text', value }
      }
    }
  }
  return { status: 'unavailable' }
}

// A unique, short-lived shell and JAR belong to this request alone. Never read
// a previous clip, stream clipboard updates, or include shell output in errors.
export async function readAndroidSelection(adb: Adb, signal: AbortSignal, verify: () => Promise<void>) {
  const jar = await readFile(resolveResources('android/scrcpy-server'), { signal })
  await waitForAndroidOperation(signal, verify)
  signal.throwIfAborted()
  const file = `/data/local/tmp/scrcpy-plus-selection-${randomUUID()}.jar`
  const opening = adb.sync()
  let uploading = false
  try {
    try {
      await waitForAndroidOperation(signal, async () => {
        const sync = await opening
        signal.throwIfAborted()
        uploading = true
        await sync.write({ filename: file, permission: 0o444, file: ReadableStream.from([jar]) })
      })
    } finally {
      await closeAndroidChannel(() => opening.then(sync => sync.dispose(), () => {}))
    }
    await waitForAndroidOperation(signal, verify)
    const command = `CLASSPATH=${file} app_process / com.genymobile.scrcpy.WorkspaceSelection`
    const output = await readAndroidShellOutput(adb, command, 96 * 1024, 6000, signal)
    return decodeSelection(output)
  } finally {
    if (uploading) {
      // Respect transport changes during cancellation as well. The only file
      // ever staged is the shipped executable, never selection data.
      const cleanup = AbortSignal.timeout(3000)
      await waitForAndroidOperation(cleanup, verify)
      await readAndroidShellOutput(adb, `rm -f ${file}`, 4096, 3000, cleanup)
    }
  }
}
