// SPDX-License-Identifier: MIT
import { MIMEType } from 'node:util'
import { AutomationFault, isRecord, MAX_IMAGE_BYTES, MAX_REQUEST_BYTES } from './protocol'

export const FRAME_CONTENT_TYPE = 'application/vnd.scrcpy-plus.frame'
export const BLOB_CONTENT_TYPE = 'application/vnd.scrcpy-plus.blob'
export const MAX_WIRE_BYTES = 4 + MAX_REQUEST_BYTES + MAX_IMAGE_BYTES

export function validArtifact(artifact: unknown, length: number): artifact is Record<string, unknown> {
  if (!isRecord(artifact) || artifact.byteLength !== length ||
      typeof artifact.artifactId !== 'string' || !artifact.artifactId.trim() ||
      typeof artifact.mimeType !== 'string') return false
  let essence: string
  try { essence = new MIMEType(artifact.mimeType).essence } catch { return false }

  if (essence === 'image/png' || essence === 'image/jpeg') {
    return length > 0 && length <= MAX_IMAGE_BYTES
  }
  return length <= MAX_REQUEST_BYTES
}

export function decodeResult(bytes: Buffer, type: string): unknown {
  if (type.split(';', 1)[0] === 'application/json') {
    if (bytes.length > MAX_REQUEST_BYTES) {
      throw new AutomationFault('INTERNAL', 'Response exceeds 1 MiB')
    }
    return JSON.parse(bytes.toString('utf8'))
  }

  const frame = type === FRAME_CONTENT_TYPE
  if ((!frame && type !== BLOB_CONTENT_TYPE) || bytes.length < 4) {
    throw new AutomationFault('INTERNAL', 'Invalid response encoding')
  }

  const metadataSize = bytes.readUInt32BE(0)
  const payloadStart = 4 + metadataSize
  const payloadSize = bytes.length - payloadStart
  if (metadataSize < 1 || metadataSize > MAX_REQUEST_BYTES ||
      payloadSize < 0 || payloadSize > MAX_IMAGE_BYTES || (frame && payloadSize === 0)) {
    throw new AutomationFault('INTERNAL', 'Invalid binary response length')
  }

  const envelope: unknown = JSON.parse(bytes.toString('utf8', 4, payloadStart))
  if (!isRecord(envelope) || envelope.ok !== true || !isRecord(envelope.data) ||
      Object.prototype.hasOwnProperty.call(envelope.data, 'bytes')) {
    throw new AutomationFault('INTERNAL', 'Invalid binary response envelope')
  }

  const data = envelope.data
  if (!(frame ? isRecord(data.frame) : validArtifact(data.artifact, payloadSize))) {
    throw new AutomationFault('INTERNAL', 'Invalid binary response metadata')
  }
  return { ...envelope, data: { ...data, bytes: bytes.subarray(payloadStart) } }
}
