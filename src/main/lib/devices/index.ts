import { renewIos, disposeIosSetup } from '../ios-provisioning'
import { app } from 'electron'
import type { DeviceDiscovery, ITarget } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { deviceEvents, getTargets, getOverview } from '../hdc'
import { discoverAndroid, getAndroidOverview } from './android'
import { discoverIos, getIosOverview } from './ios-usbmux'
import { nativeMirrors } from '../../window/nativeMirror'
import * as screencast from '../../window/screencast'

export const mirrorSessions = nativeMirrors
let current = new Map<string, ITarget>()
let reconcileTools: ((targets: ITarget[]) => void) | undefined
let refreshing: Promise<DeviceDiscovery> | undefined
let harmonyRead: Promise<ITarget[]> | undefined

function harmonyTargets() {
  // A legacy HDC request may outlive the discovery deadline; do not duplicate it.
  if (!harmonyRead) harmonyRead = getTargets(true).finally(() => { harmonyRead = undefined })
  return new Promise<ITarget[]>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('HDC discovery timed out')), 6500)
    harmonyRead!.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
export function getDevices(): Promise<DeviceDiscovery> {
  if (refreshing) return refreshing
  refreshing = discover().finally(() => { refreshing = undefined })
  return refreshing
}
async function discover(): Promise<DeviceDiscovery> {
  const providers = [
    { name: 'harmony', run: async () => (await harmonyTargets()).map(target => ({ ...target,
      platform: 'harmony' as const, connectionId: target.key, state: target.state || 'ready' as const })) },
    { name: 'android', run: discoverAndroid },
    { name: 'ios', run: discoverIos },
  ]
  const results = await Promise.allSettled(providers.map(provider => provider.run()))
  const targets: ITarget[] = [], errors: string[] = []
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      targets.push(...result.value)
      if (providers[index].name === 'ios') {
        reconcileTools?.(result.value)
        void mirrorSessions.reconcileIos(result.value)
      }
      const online = new Set(result.value.filter(target => target.state !== 'offline').map(target => target.key))
      for (const session of [...screencast.listSessions(), ...mirrorSessions.list()]) {
        if (session.platform === providers[index].name && !online.has(session.deviceKey)) {
          if (session.platform === 'harmony') screencast.closeSession(session.id, true)
          else if (session.platform !== 'ios') void mirrorSessions.stop(session.id).catch(() => console.error('Disconnected session cleanup unconfirmed'))
        }
      }
    }
    else errors.push(providers[index].name)
  })
  current = new Map(targets.map(target => [target.key, target]))
  return { targets, errors }
}
export function getCurrentDevice(key: string) {
  return current.get(key)
}
export async function startSelected(key: string) {
  if (typeof key !== 'string') throw new Error('Invalid device key')
  const target = current.get(key)
  if (!target) throw new Error('Refresh devices before starting')
  if (target.platform === 'harmony') {
    if (target.state !== 'ready') throw new Error('Device requires authorization')
    await screencast.showWin(target)
  }
  else await mirrorSessions.start(target)
}
export function init(disposeTools?: () => Promise<void>, onIosDiscovery?: (targets: ITarget[]) => void) {
  // A device key may reappear on the replacement daemon. Its old capture and
  // queued input belong to the removed connection, even if the key is equal.
  deviceEvents.on('serverChanged', (port: number) => {
    screencast.changeServer(port)
    for (const [key, target] of current) if (target.platform === 'harmony') current.delete(key)
  })
  reconcileTools = onIosDiscovery
  handleEvent('getDevices', getDevices)
  handleEvent('getDeviceOverview', async (key: string) => {
    if (typeof key !== 'string') throw new Error('Invalid device key')
    const target = current.get(key)
    if (!target || (target.state && target.state !== 'ready')) throw new Error('Device unavailable')
    if (target.platform === 'android') return getAndroidOverview(target)
    if (target.platform === 'ios' && target.transport === 'usb') return getIosOverview(target)
    if (!target.platform || target.platform === 'harmony') return getOverview(target.key)
    throw new Error('Unsupported overview platform')
  })
  handleEvent('getMirrorSessions', () => [...screencast.listSessions(), ...mirrorSessions.list()])
  handleEvent('stopMirrorSession', async (id: string) => {
    if (typeof id !== 'string') throw new Error('Invalid session')
    if (!screencast.closeSession(id)) await mirrorSessions.stop(id, 'gui')
  })
  const renewal = setInterval(() => {
    void getDevices().then(result => renewIos(result.targets.filter(t => t.platform === 'ios' && t.transport === 'usb' && t.state === 'ready').map(t => t.connectionId!))).catch(() => {})
  },60000)
  renewal.unref()
  let cleaned = false, stopping = false
  app.on('before-quit', event => {
    if (cleaned) return
    event.preventDefault()
    if (stopping) return
    stopping = true
    clearInterval(renewal); disposeIosSetup()
    screencast.dispose()
    void Promise.allSettled([mirrorSessions.dispose(), disposeTools?.()]).then(results => {
      for (const result of results) if (result.status === 'rejected') console.error('Device cleanup unconfirmed', result.reason)
    })
      .finally(() => { cleaned = true; app.quit() })
  })
}
