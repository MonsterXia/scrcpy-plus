import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import { AutomationFault, isRecord, MAX_IMAGE_BYTES } from '../common/automation/protocol'
import { validArtifact } from '../common/automation/wire'
import { HostFilePublishError, publishDownloadedFile } from '../main/lib/devices/deviceFileSave'
export async function writeScreenshot(value: unknown, output: string, overwrite: boolean) {
  if (!isRecord(value) || !isRecord(value.frame) || !(value.bytes instanceof Uint8Array) || !value.bytes.byteLength || value.bytes.byteLength > MAX_IMAGE_BYTES) throw new AutomationFault('INTERNAL', 'Invalid screenshot result')
  return writeOutput(value.bytes,value.frame,output,overwrite)
}
export async function writeArtifact(value: unknown, output: string, overwrite: boolean) {
  if (!isRecord(value) || !(value.bytes instanceof Uint8Array) || !validArtifact(value.artifact, value.bytes.byteLength)) throw new AutomationFault('INTERNAL','Invalid artifact result')
  return writeOutput(value.bytes,value.artifact,output,overwrite)
}
export async function writeOutput(bytes: Uint8Array, metadata: Record<string,unknown>, output: string, overwrite: boolean) {
  const destination = path.resolve(output), temporary = path.join(path.dirname(destination), `.scrcpy-${randomUUID()}.tmp`)
  let retain = false
  try {
    const handle = await fs.open(temporary, 'wx', 0o600)
    try { await handle.writeFile(bytes); await handle.sync() } finally { await handle.close() }
    if (overwrite) await fs.rename(temporary, destination)
    else await publishDownloadedFile(temporary, destination, new AbortController().signal)
    return { ...metadata, path: destination }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' || (error instanceof HostFilePublishError && error.code === 'exists')) {
      throw new AutomationFault('INVALID_ARGUMENT', 'Output already exists; choose another path or use --overwrite')
    }
    if (error instanceof HostFilePublishError) {
      retain = true
      if (error.code === 'publishUnsupported') {
        throw new AutomationFault('UNAVAILABLE', `Cannot publish without replacing an existing file; the complete copy remains at ${temporary}`)
      }
      throw new AutomationFault('OUTCOME_UNKNOWN', `Output publication was not confirmed; check ${destination} and ${temporary}`, 'unknown')
    }
    if (error instanceof AutomationFault) throw error
    throw new AutomationFault('UNAVAILABLE', 'Could not write output artifact')
  } finally { if (!retain) await fs.unlink(temporary).catch(() => {}) }
}
export async function readText(source: AsyncIterable<Uint8Array | string>, context: { deadline: number; signal: AbortSignal }, maximum = 65536) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let abort: (() => void) | undefined
  let stopped = false
  const chunks: Buffer[] = []; let size = 0
  try {
    return await Promise.race([(async () => {
      for await (const chunk of source) {
        if (stopped) throw new AutomationFault('CANCELLED', 'Text input cancelled')
        const bytes = Buffer.from(chunk); size += bytes.length
        if (size > maximum) throw new AutomationFault('INVALID_ARGUMENT', 'Text input exceeds ' + maximum / 1024 + ' KiB')
        chunks.push(bytes)
      }
      try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) }
      catch { throw new AutomationFault('INVALID_ARGUMENT', 'Text input must be valid UTF-8') }
    })(), new Promise<never>((_resolve,reject) => {
      abort = () => reject(new AutomationFault('CANCELLED', 'Text input cancelled'))
      timer = setTimeout(() => reject(new AutomationFault('TIMEOUT', 'Text input timed out')), Math.max(1, context.deadline - Date.now()))
      context.signal.addEventListener('abort', abort, { once: true })
      if (context.signal.aborted) abort()
    })])
  } finally { stopped = true; clearTimeout(timer); if (abort) context.signal.removeEventListener('abort', abort) }
}
