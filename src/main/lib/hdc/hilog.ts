import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
export { registerHilogSessions as init } from './hilogSessions'

// Finite capture has its own reader and never clears or pauses GUI logs.
export async function captureHilog(key: string,durationMs: number,maxBytes: number,context: DeviceOperationContext) {
  if (context.deviceKey !== key || !context.captureHost) throw new Error('Device context mismatch')
  const result=await context.captureHost(['shell','hilog','-v','wrap','-v','epoch'],durationMs,maxBytes)
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(Buffer.from(result.bytes).toString('utf8'))) throw new Error('Device log capture failed')
  return result
}
