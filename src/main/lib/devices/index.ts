import { renewIos, disposeIosSetup } from '../ios-provisioning'
import { app } from 'electron'
import type { DeviceDiscovery, ITarget } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { deviceEvents, getHarmonyTargetSnapshot, getOverview } from '../hdc'
import { discoverAndroid, getAndroidOverview } from './android'
import { discoverIos, getIosOverview } from './ios-usbmux'
import { nativeMirrors } from '../../window/nativeMirror'
import * as screencast from '../../window/screencast'

export const mirrorSessions = nativeMirrors
let current = new Map<string, ITarget>()
let reconcileTools: ((targets: ITarget[]) => void) | undefined
let refreshing: Promise<DeviceDiscovery> | undefined
type HarmonySnapshot = Awaited<ReturnType<typeof getHarmonyTargetSnapshot>>
let harmonyRead: Promise<HarmonySnapshot> | undefined

function harmonyTargets() {
  if (harmonyRead) return harmonyRead
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('HDC discovery timed out')
      controller.abort(error)
      reject(error)
    }, 6500)
  })
  harmonyRead = Promise.race([getHarmonyTargetSnapshot(controller.signal), deadline]).finally(() => {
    clearTimeout(timer)
    harmonyRead = undefined
  })
  return harmonyRead
}
export function getDevices(): Promise<DeviceDiscovery> {
  if (refreshing) return refreshing
  refreshing = discover().finally(() => { refreshing = undefined })
  return refreshing
}
async function discover(): Promise<DeviceDiscovery> {
  const providers: {
    name: 'harmony' | 'android' | 'ios'
    run: () => Promise<{
      targets: ITarget[]
      isCurrent?: () => boolean
      ownsTarget?: (key: string) => boolean
      partial?: boolean
      canConfirmAbsence?: (key: string) => boolean
    }>
  }[] = [
    { name: 'harmony', async run() {
      const { targets, isCurrent, ownsTarget } = await harmonyTargets()
      return { isCurrent, ownsTarget, targets: targets.map(target => ({ ...target,
        platform: 'harmony' as const, connectionId: target.key, state: target.state || 'ready' as const })) }
    } },
    { name: 'android', run: discoverAndroid },
    { name: 'ios', run: async () => ({ targets: await discoverIos() }) },
  ]
  const results = await Promise.allSettled(providers.map(provider => provider.run()))
  const targets: ITarget[] = [], errors: string[] = []
  results.forEach((result, index) => {
    const { name } = providers[index]
    if (result.status === 'rejected' || result.value.isCurrent?.() === false) {
      if (name === 'harmony') {
        // A failed read breaks a stability streak but cannot prove removal.
        for (const session of screencast.listSessions()) {
          if (session.state === 'waiting') screencast.reconcileConnection(session.deviceKey)
        }
      }
      errors.push(name)
      return
    }
    const { targets: found, ownsTarget, partial, canConfirmAbsence } = result.value
    if (partial) errors.push(name)
    const items = ownsTarget ? found.filter(({ key }) => ownsTarget(key)) : found
    targets.push(...items)
    if (name === 'ios') {
      reconcileTools?.(items)
      void mirrorSessions.reconcileIos(items)
    }
    const online = new Set(items.filter(target => target.state !== 'offline').map(target => target.key))
    if (name === 'harmony') {
      for (const session of screencast.listSessions()) {
        const matches = items.filter(item => item.key === session.deviceKey)
        if (matches.length <= 1) screencast.reconcileConnection(session.deviceKey, matches[0])
        else if (session.state === 'waiting') screencast.reconcileConnection(session.deviceKey)
      }
    }
    for (const session of mirrorSessions.list()) {
      if (session.platform === name && !online.has(session.deviceKey) && canConfirmAbsence?.(session.deviceKey) !== false) {
        if (session.platform !== 'ios') void mirrorSessions.stop(session.id).catch(() => console.error('Disconnected session cleanup unconfirmed'))
      }
    }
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
  deviceEvents.on('remove', (key: string) => {
    if (current.get(key)?.platform === 'harmony') current.delete(key)
    if (screencast.listSessions().some(s => s.deviceKey === key)) screencast.reconcileConnection(key)
  })
  deviceEvents.on('trackerLost', () => {
    for (const [key, target] of current) if (target.platform === 'harmony') current.delete(key)
    for (const session of screencast.listSessions()) screencast.reconcileConnection(session.deviceKey)
  })
  reconcileTools = onIosDiscovery
  handleEvent('getDevices', getDevices)
  handleEvent('getDeviceOverview', async (key: string, generation?: number) => {
    if (typeof key !== 'string') throw new Error('Invalid device key')
    const target = current.get(key)
    if (!target || (target.state && target.state !== 'ready')) throw new Error('Device unavailable')
    if (target.platform === 'android') return getAndroidOverview(target)
    if (target.platform === 'ios' && target.transport === 'usb') return getIosOverview(target)
    if (!target.platform || target.platform === 'harmony') {
      if (generation !== target.connectionGeneration) throw new Error('Device connection changed')
      return getOverview(target.key, undefined, generation)
    }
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
