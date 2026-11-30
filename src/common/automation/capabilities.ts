import type { ITarget } from '../types'
export interface Capability { supported: boolean; available: boolean; reason?: string; directions?: readonly string[] }
const allPlatforms = ['android', 'harmony', 'ios'] as const
const platformOperations: Record<string, readonly string[]> = {
  'sessions.start': ['android', 'harmony', 'ios'],
  'screen.capture': ['android', 'harmony', 'ios'],
  'input.tap': ['android', 'harmony', 'ios'], 'input.swipe': ['android', 'harmony', 'ios'],
  'input.scroll': ['android', 'harmony', 'ios'], 'input.text': ['android', 'harmony', 'ios'], 'input.key': ['android', 'harmony', 'ios'],
  'screen.snapshot': allPlatforms, 'webviews.list': allPlatforms, 'webviews.dom': allPlatforms, 'files.list': allPlatforms,
  'apps.start': allPlatforms, 'apps.stop': allPlatforms, 'apps.install': allPlatforms, 'apps.uninstall': allPlatforms,
  'apps.clear-data': ['android', 'harmony'], 'apps.clear-cache': ['android', 'harmony'],
  'overview.get': allPlatforms, 'apps.list': allPlatforms, 'apps.info': allPlatforms, 'apps.top': allPlatforms,
  'processes.list': allPlatforms, 'processes.stop': ['ios'], 'logs.capture': allPlatforms, 'layout.dump': allPlatforms,
  'shell.run': ['android', 'harmony'], 'ports.list': allPlatforms, 'ports.add': allPlatforms, 'ports.remove': allPlatforms,
}
export function deviceCapabilities(target: Pick<ITarget, 'key' | 'platform' | 'state' | 'transport'>, enabled: ReadonlySet<string>, running = false): Record<string, Capability> {
  return Object.fromEntries(Object.entries(platformOperations).map(([operation, platforms]) => {
    const needsFrame = operation.startsWith('input.') || operation === 'screen.capture'
    const sessionReady = running && (needsFrame || operation === 'sessions.start')
    const receiverStart = operation === 'sessions.start' && target.key === 'ios:airplay-receiver'
    if (target.platform === 'ios' && target.transport !== 'usb' && !['sessions.start','screen.capture'].includes(operation)) return [operation, { supported: false, available: false, reason: 'platform-unsupported' }]
    if (!target.platform || !platforms.includes(target.platform)) return [operation, { supported: false, available: false, reason: 'platform-unsupported' }]
    if (!enabled.has(operation)) return [operation, { supported: false, available: false, reason: 'not-implemented' }]
    if (target.state !== 'ready' && !receiverStart && !sessionReady) return [operation, { supported: true, available: false, reason: target.state || 'unavailable' }]
    if (needsFrame && !running) return [operation, { supported: true, available: false, reason: 'session-required' }]
    const directions = operation.startsWith('ports.') ? (target.platform === 'ios' ? ['forward'] : ['forward', 'reverse']) : undefined
    return [operation, { supported: true, available: true, ...(directions && { directions }) }]
  }))
}
