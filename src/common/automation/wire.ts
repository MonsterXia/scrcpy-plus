import { AutomationFault, isRecord, MAX_IMAGE_BYTES, MAX_REQUEST_BYTES } from './protocol'
import type { AutomationResult } from './protocol'
import { BLOB_CONTENT_TYPE, FRAME_CONTENT_TYPE, validArtifact } from './wireReader'

export { BLOB_CONTENT_TYPE, FRAME_CONTENT_TYPE, MAX_WIRE_BYTES, decodeResult, validArtifact } from './wireReader'

export function encodeResult(result: AutomationResult): { type: string; body: Buffer } {
  if (result.ok && isRecord(result.data) && result.data.bytes instanceof Uint8Array) {
    const { bytes, ...data } = result.data
    const frame = isRecord(data.frame)
    const valid = frame ? bytes.byteLength > 0 && bytes.byteLength <= MAX_IMAGE_BYTES : validArtifact(data.artifact, bytes.byteLength)
    const envelope = Buffer.from(JSON.stringify({ ...result, data }))
    if (!valid || envelope.length > MAX_REQUEST_BYTES) throw new AutomationFault('INTERNAL', 'Invalid binary result')
    const length = Buffer.alloc(4); length.writeUInt32BE(envelope.length)
    return { type: frame ? FRAME_CONTENT_TYPE : BLOB_CONTENT_TYPE, body: Buffer.concat([length, envelope, bytes]) }
  }
  const body = Buffer.from(JSON.stringify(result))
  if (body.length > MAX_REQUEST_BYTES) throw new AutomationFault('INTERNAL', 'Response exceeds 1 MiB')
  return { type: 'application/json; charset=utf-8', body }
}
