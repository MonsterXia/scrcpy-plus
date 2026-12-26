import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { registerHilogSessions } from './hilogSessions'
import type { DeviceClient } from './serverPort'

let invalidateSessions: ReturnType<typeof registerHilogSessions> | undefined

export function matchesHilog(id: string, key: string, generation: number) {
  return invalidateSessions?.matches(id, key, generation) ?? false
}

export function init(client: DeviceClient) {
  invalidateSessions = registerHilogSessions(client)
}

// Host lifecycle calls this on device removal, or without a key after a
// service replacement or known loss of continuity at the same endpoint.
export function invalidateHilog(key?: string) {
  invalidateSessions?.(key)
}

// Finite capture has its own reader and never clears or pauses GUI logs.
export async function captureHilog(key: string,durationMs: number,maxBytes: number,context: DeviceOperationContext) {
  if (context.deviceKey !== key || !context.captureHost) throw new Error('Device context mismatch')
  const result=await context.captureHost(['shell','hilog','-v','wrap','-v','epoch'],durationMs,maxBytes)
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(Buffer.from(result.bytes).toString('utf8'))) throw new Error('Device log capture failed')
  return result
}
