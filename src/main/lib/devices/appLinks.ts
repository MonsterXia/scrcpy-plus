// SPDX-License-Identifier: MIT
import { validLinkRequest, type LinkRequest, type LinkResult, type LinkTarget } from 'common/appLinks'
import { checkHarmonyLink, openHarmonyLink } from '../hdc/appLinks'
import { registerHarmonyToolHandler } from '../hdc/toolDocument'
import { openAndroidLink } from './androidLinks'

export function registerAppLinks() {
  registerHarmonyToolHandler('checkAppLink', (owner, target: LinkTarget) =>
    checkHarmonyLink(target, owner.signal))
  let active: { id: string; controller: AbortController } | undefined
  registerHarmonyToolHandler('cancelAppLink', (_owner, id: string) => {
    if (active?.id === id) active?.controller.abort()
  })
  registerHarmonyToolHandler('openAppLink', async (owner, id: string, request: LinkRequest): Promise<LinkResult> => {
    if (active || typeof id !== 'string' || !id || id.length > 64 || !validLinkRequest(request) || owner.signal.aborted)
      return { receipt: 'unsent', state: 'unavailable' }
    const controller = new AbortController()
    active = { id, controller }
    const signal = AbortSignal.any([owner.signal, controller.signal])
    try {
      if (request.platform === 'harmony') return await openHarmonyLink(request, signal)
      return await openAndroidLink(request, signal)
    } catch {
      // Never forward device output or command strings across IPC.
      return { receipt: 'unknown', state: signal.aborted ? 'cancelled' : 'unavailable' }
    } finally {
      active = undefined
    }
  })
}
