import { inspectIosServices, renewIos, disposeIosSetup } from '../ios-provisioning'
import { app } from 'electron'
import type { DeviceDiscovery, HarmonyTarget, ITarget } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { deviceEvents, diagnoseHdc, getHarmonyTargetSnapshot, getHarmonyOverview } from '../hdc'
import { diagnoseAndroid, discoverAndroid, getAndroidOverview, isCurrentTemporaryAndroid, setAndroidConflictHandler } from './android'
import { selectWorkflowEmulator, workflowEmulatorSerial } from '../../../common/automation/workflowEmulator'
import { temporaryAndroidKey } from './androidTarget'
import { diagnoseIos, discoverIos, getIosOverview, isCurrentIos } from './ios-usbmux'
import { nativeMirrors } from '../../window/nativeMirror'
import * as screencast from '../../window/screencast'
import type { createMirrorStartup } from '../../window/mirrorStartup'

export const mirrorSessions = nativeMirrors
type DesktopStartup = Pick<ReturnType<typeof createMirrorStartup>, 'manual' | 'discovered' | 'dispose'>
let mirrorStartup: DesktopStartup | undefined
let current = new Map<string, ITarget>()
// Ordinary discovery never includes temporary transports or workflow selectors.
let temporaryAndroid: ITarget[] = []

function temporaryAndroidDevice(key: string, attachment: number) {
  if (!Number.isSafeInteger(attachment) || attachment <= 0 || current.has(key)) return
  const matches = temporaryAndroid.filter(device => device.key === key)
  const target = matches[0]
  if (matches.length === 1 && target.platform === 'android' && (target.transport === 'network' || target.transport === 'emulator') &&
      target.state === 'ready' && !target.ambiguousIdentity && target.androidAttachment === attachment &&
      target.connectionId && key === temporaryAndroidKey(target.transport === 'emulator', target.connectionId)) return target
}

// A pre-existing poll may have read the list before host:connect completed.
// Wait for it to settle, then request a post-connect snapshot.
export async function refreshTemporaryAndroid(signal: AbortSignal) {
  if (refreshing) await refreshing
  signal.throwIfAborted()
  await getDevices()
  signal.throwIfAborted()
  return temporaryAndroid
}

export async function openTemporaryAndroidMirror(owner: { signal: AbortSignal }, key: string, attachment: number) {
  owner.signal.throwIfAborted()
  if (!temporaryAndroidDevice(key, attachment) || !await isCurrentTemporaryAndroid(key, attachment))
    throw Error('Temporary Android connection unavailable')
  owner.signal.throwIfAborted()
  const selected = temporaryAndroidDevice(key, attachment)
  if (!selected || mirrorSessions.list().some(session => session.deviceKey === key))
    throw Error('Temporary Android connection changed')
  await mirrorSessions.start(selected)
}

// Removing one of two identical serials does not reveal which phone remains.
const conflicts = new Set<string>()
export function hasIdentityConflict(id: string) {
  return conflicts.has(id)
}
let history: { set: (key: string, value: string[]) => void } | undefined
let dirty = false

export function initIdentityHistory(store: { get(key: string): unknown; set(key: string, value: string[]): void }) {
  const saved = store.get('deviceIdentityConflicts')
  if (Array.isArray(saved)) for (const key of saved) {
    if (typeof key === 'string') conflicts.add(key)
  }
  history = store
  // A short-lived duplicate seen between workspace polls is still a
  // permanent identity conflict, even if neither device was selected.
  setAndroidConflictHandler(keys => {
    for (const key of keys) {
      rememberConflict('android', key)
      const target = current.get(key)
      if (target?.platform === 'android') target.ambiguousIdentity = true
    }
    saveConflicts()
  })
}

function rememberConflict(platform: string, key: string) {
  const id = platform + '/' + key
  if (conflicts.has(id) || !key || key.length > 256) return
  conflicts.add(id)
  dirty = true
}

function protectIdentities(targets: ITarget[]) {
  for (const group of Map.groupBy(targets, device => device.key).values()) {
    for (const device of group) {
      if (device.platform && (device.ambiguousIdentity || group.length > 1)) {
        rememberConflict(device.platform, device.key)
      }
      if (conflicts.has(device.platform + '/' + device.key)) device.ambiguousIdentity = true
    }
  }
  saveConflicts()
}

function saveConflicts() {
  if (!dirty || !history) return
  try {
    history.set('deviceIdentityConflicts', [...conflicts])
    dirty = false
  } catch {
    console.warn('Could not persist duplicate device identities')
  }
}
let reconcileTools: ((targets: ITarget[]) => void) | undefined
let refreshing: Promise<DeviceDiscovery> | undefined
type HarmonySnapshot = Omit<Awaited<ReturnType<typeof getHarmonyTargetSnapshot>>, 'targets'> & { targets: HarmonyTarget[] }
let harmonyRead: { promise: Promise<HarmonySnapshot>; interrupted: Set<string> } | undefined
// The GUI can confirm a reconnect while a full inventory still waits for other platforms.
// This snapshot may select display settings only, never a transport for commands.
let mirrorSnapshot: { evidence: HarmonySnapshot; targets: Map<string, HarmonyTarget> } | undefined
// A full scan keeps its original read until the other platforms settle.
// A later GUI probe may invalidate a key, never supply a replacement device.
let inventoryInterruptions: Set<string> | undefined

function interruptHarmony(key: string) {
  mirrorSnapshot?.targets.delete(key)
  harmonyRead?.interrupted.add(key)
  inventoryInterruptions?.add(key)
  if (current.get(key)?.platform === 'harmony') current.delete(key)
}

function checkUniqueKeys(keys: string[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key)
    seen.add(key)
  }
  if (duplicates.size) {
    for (const key of duplicates) {
      rememberConflict('harmony', key)
      interruptHarmony(key)
    }
    saveConflicts()
    for (const session of screencast.listSessions()) {
      if (session.state === 'waiting' && duplicates.has(session.deviceKey)) screencast.reconcileConnection(session.deviceKey)
    }
  }
  return duplicates
}

function reconcileHarmony(snapshot?: HarmonySnapshot) {
  const valid = snapshot && snapshot.isCurrent?.() !== false
  mirrorSnapshot = valid ? { evidence: snapshot, targets: new Map(snapshot.targets
    .filter(target => !harmonyRead?.interrupted.has(target.key)).map(target => [target.key, target])) } : undefined
  for (const session of screencast.listSessions()) {
    const key = session.deviceKey
    if (harmonyRead?.interrupted.has(key)) continue
    const matches = valid && snapshot.ownsTarget?.(key) !== false
      ? snapshot.targets.filter(target => target.key === key) : undefined
    if (matches && matches.length <= 1) screencast.reconcileConnection(key, matches[0])
    // An ambiguous or failed read breaks continuity but cannot prove removal.
    else if (session.state === 'waiting') screencast.reconcileConnection(key)
  }
}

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
  // Observe each physical read once, even if both the tracker and getDevices
  // are waiting for it. Slow Android/iOS results must not delay or replay it.
  const promise = Promise.race([getHarmonyTargetSnapshot(controller.signal), deadline]).then(snapshot => {
    const targets: HarmonyTarget[] = snapshot.targets.map(target => ({
      ...target, platform: 'harmony', connectionId: target.key, state: target.state || 'ready',
    }))
    const result = { ...snapshot, targets }
    reconcileHarmony(result)
    checkUniqueKeys(targets.map(target => target.key))
    return result
  }, error => {
    reconcileHarmony()
    throw error
  }).finally(() => {
    clearTimeout(timer)
    harmonyRead = undefined
  })
  harmonyRead = { promise, interrupted: new Set() }
  return harmonyRead
}
export function getDevices(): Promise<DeviceDiscovery> {
  if (refreshing) return refreshing
  refreshing = discover().finally(() => {
    inventoryInterruptions = undefined
    refreshing = undefined
  })
  return refreshing
}
async function discover(): Promise<DeviceDiscovery> {
  const providers: {
    name: 'harmony' | 'android' | 'ios'
    run: () => Promise<{
      targets: ITarget[]
      temporaryAndroid?: ITarget[]
      isCurrent?: () => boolean
      ownsTarget?: (key: string) => boolean
      partial?: boolean
      canConfirmAbsence?: (key: string) => boolean
    }>
  }[] = [
    { name: 'harmony', run: () => {
      const read = harmonyTargets()
      inventoryInterruptions = read.interrupted
      return read.promise
    } },
    { name: 'android', run: discoverAndroid },
    { name: 'ios', run: async () => ({ targets: await discoverIos() }) },
  ]
  const results = await Promise.allSettled(providers.map(provider => provider.run()))
  const targets: ITarget[] = [], errors: string[] = []
  temporaryAndroid = []
  let iphones: ITarget[] | undefined
  let android: { partial?: boolean; canConfirmAbsence?: (key: string) => boolean } | undefined
  results.forEach((result, index) => {
    const { name } = providers[index]
    if (result.status === 'rejected' || result.value.isCurrent?.() === false) {
      errors.push(name)
      return
    }
    const { targets: found, ownsTarget, partial } = result.value
    if (name === 'android') {
      temporaryAndroid = (result.value.temporaryAndroid ?? []).filter(row =>
        !row.androidAttachment || ownsTarget?.(row.key) !== false)
      android = result.value
    }
    if (partial) errors.push(name)
    const items = found.filter(({ key }) => ownsTarget?.(key) !== false &&
      !(name === 'harmony' && inventoryInterruptions?.has(key)))
    targets.push(...items)
    if (name === 'ios') {
      reconcileTools?.(items)
      iphones = items
    }
  })
  protectIdentities(targets)
  current = new Map(targets.map(target => [target.key, target]))
  // A failed read also breaks temporary connection continuity. The endpoint can be reused
  // by a different phone, even if it is back on the very next poll.
  for (const { id, platform, deviceKey, temporaryAndroid: binding } of mirrorSessions.list()) {
    if (platform === 'android' && !binding) {
      void mirrorSessions.reconcileAndroid(id, {
        target: current.get(deviceKey),
        complete: !!android && !android.partial,
        confirmed: !!android && android.canConfirmAbsence?.(deviceKey) !== false,
      }).catch(() => console.error('Android USB mirror cleanup unconfirmed'))
    }
    if (binding && temporaryAndroidDevice(deviceKey, binding.attachment)?.connectionId !== binding.endpoint)
      void mirrorSessions.stop(id).catch(() => console.error('Temporary Android mirror cleanup unconfirmed'))
  }
  // Reconnecting mirrors must observe this discovery's generation and conflict flags.
  if (iphones) void mirrorSessions.reconcileIos(iphones)
  return { targets, errors }
}
// Workflow devices are separate even on the automation discovery path. A
// selector from a previous connection cannot fall back to a current number.
function workflowEmulators() {
  return temporaryAndroid.flatMap(row => {
    if (row.platform !== 'android' || !row.workflowKey || !row.androidAttachment ||
        current.has(row.workflowKey) || temporaryAndroidDevice(row.key, row.androidAttachment) !== row) return []
    const selected = selectWorkflowEmulator(row)
    return selected ? [selected] : []
  })
}

export async function getAutomationDevices(): Promise<DeviceDiscovery> {
  const result = await getDevices()
  const emulators = workflowEmulators()
  return emulators.length ? { ...result, workflowEmulators: emulators } : result
}

export function getCurrentAutomationDevice(key: string) {
  if (workflowEmulatorSerial(key)) return workflowEmulators().find(row => row.key === key)
  return getCurrentDevice(key)
}

export function getCurrentDevice(key: string) {
  return current.get(key)
}
export function getMirrorPreferenceDevice(key: string) {
  const device = current.get(key)
  if (device && device.platform !== 'harmony') return device
  if (!mirrorSnapshot || conflicts.has('harmony/' + key) || mirrorSnapshot.evidence.isCurrent?.() === false ||
      mirrorSnapshot.evidence.ownsTarget?.(key) === false) return
  return mirrorSnapshot.targets.get(key)
}
export async function verifyStartupIos(target: ITarget) {
  if (target.platform !== 'ios' || !target.connectionId || !target.connectionGeneration ||
      !await isCurrentIos(target.key, target.connectionGeneration)) return 'unavailable' as const
  const { mode, wda } = await inspectIosServices(target.connectionId)
  if (!await isCurrentIos(target.key, target.connectionGeneration)) return 'unavailable' as const
  if (mode === 'trustRequired' || mode === 'unchecked') return 'unauthorized' as const
  if (mode !== 'confirmed' || wda !== 'confirmed') return 'wdaUnavailable' as const
  return 'ready' as const
}

export async function startSelected(key: string, automatic = false) {
  if (typeof key !== 'string') throw new Error('Invalid device key')
  const target = current.get(key)
  if (!target) throw new Error('Refresh devices before starting')
  mirrorStartup?.manual(key)
  if (target.platform === 'harmony') {
    if (target.state !== 'ready') throw new Error('Device requires authorization')
    await screencast.showWin(target)
  }
  // A saved rule does not authorize ReplayKit's broadcast confirmation.
  else if (automatic && target.platform === 'ios') await mirrorSessions.start(target, true, true, true)
  else await mirrorSessions.start(target)
}
export function init(disposeTools?: () => Promise<void>, onIosDiscovery?: (targets: ITarget[]) => void,
  startup?: DesktopStartup) {
  mirrorStartup = startup
  // A device key may reappear on the replacement daemon. Its old capture and
  // queued input belong to the removed connection, even if the key is equal.
  deviceEvents.on('serverChanged', (port: number) => {
    mirrorSnapshot = undefined
    screencast.changeServer(port)
    for (const [key, target] of current) if (target.platform === 'harmony') current.delete(key)
  })
  deviceEvents.on('remove', (key: string) => {
    interruptHarmony(key)
    if (screencast.listSessions().some(s => s.deviceKey === key)) screencast.reconcileConnection(key)
  })
  // A parameter probe publishes its list before the (possibly slow) param get.
  // Reject ambiguous keys immediately, including while a prior scan waits.
  deviceEvents.on('targets', checkUniqueKeys)
  deviceEvents.on('trackerSnapshot', (keys: string[]) => {
    const duplicates = checkUniqueKeys(keys)
    let probe = false
    for (const session of screencast.listSessions()) {
      if (session.state !== 'waiting') continue
      const key = session.deviceKey
      if (duplicates.has(key)) continue
      if (!keys.includes(key)) {
        // An earlier parameter request may finish after this ambiguous poll.
        interruptHarmony(key)
        screencast.reconcileConnection(key)
      } else probe = true
    }
    if (probe && !harmonyRead) {
      // Keys alone do not establish identity or readiness. A failed probe
      // resets the candidate; the next tracker poll can try again.
      void harmonyTargets().promise.catch(() => {})
    }
  })
  deviceEvents.on('trackerLost', () => {
    mirrorSnapshot = undefined
    for (const [key, target] of current) if (target.platform === 'harmony') current.delete(key)
    for (const session of screencast.listSessions()) screencast.reconcileConnection(session.deviceKey)
  })
  reconcileTools = onIosDiscovery
  handleEvent('getDevices', async () => {
    const inventory = await getDevices()
    // Only the desktop inventory drives a saved rule. Internal tool reads
    // and the periodic iOS renewal scan must never open a window.
    void startup?.discovered(inventory).catch(() => console.warn('Mirror startup unavailable'))
    return temporaryAndroid.length ? { ...inventory, temporaryAndroid } : inventory
  })
  handleEvent('diagnoseDevices', async (platform: string) => {
    if (platform === 'android') return diagnoseAndroid()
    if (platform === 'ios') return diagnoseIos(inspectIosServices, (key, generation) =>
      mirrorSessions.iosDiagnosticSession(key, generation))
    if (platform === 'harmony') {
      const targets = [...current.values()].filter(target => target.platform === 'harmony')
      const steps = await diagnoseHdc(targets)
      for (const { key, connectionGeneration } of targets) {
        const latest = current.get(key)
        if (latest?.platform !== 'harmony' || latest.connectionGeneration !== connectionGeneration) {
          throw new Error('Device connection changed')
        }
        steps.push(...screencast.diagnoseCapture(key, connectionGeneration))
      }
      for (const session of screencast.listSessions()) {
        if (session.state === 'waiting' && !targets.some(d => d.key === session.deviceKey)) {
          steps.push({ key: session.deviceKey, stage: 'capture', result: 'reconnecting' })
        }
      }
      return steps
    }
    throw new Error('Unsupported diagnostics platform')
  })
  handleEvent('openIosMirror', async (key: string, generation: number, mode: string) => {
    if (typeof key !== 'string' || !Number.isSafeInteger(generation) || !['prepare', 'screenshots'].includes(mode)
      || !await isCurrentIos(key, generation)) throw new Error('Invalid iPhone connection')
    const target = current.get(key)
    if (target?.platform !== 'ios' || target.transport !== 'usb' || target.state !== 'ready' ||
      target.connectionGeneration !== generation || mirrorSessions.list().some(s => s.deviceKey === key)) {
      throw new Error('Refresh devices before starting')
    }
    mirrorStartup?.manual(key)
    await mirrorSessions.start(target, true, mode === 'screenshots')
  })
  handleEvent('getDeviceOverview', async (key: string, generation?: number) => {
    if (typeof key !== 'string') throw new Error('Invalid device key')
    const target = current.get(key)
    if (!target || (target.state && target.state !== 'ready')) throw new Error('Device unavailable')
    if (target.platform === 'android') return getAndroidOverview(target)
    if (target.platform === 'ios' && target.transport === 'usb') return getIosOverview(target)
    if (target.platform === 'harmony') {
      if (generation !== target.connectionGeneration) throw new Error('Device connection changed')
      return getHarmonyOverview(target.key, undefined, generation)
    }
    throw new Error('Unsupported overview platform')
  })
  handleEvent('getMirrorSessions', () => [...screencast.listSessions(), ...mirrorSessions.list()])
  handleEvent('stopMirrorSession', async (id: string) => {
    if (typeof id !== 'string') throw new Error('Invalid session')
    const session = [...screencast.listSessions(), ...mirrorSessions.list()].find(item => item.id === id)
    if (session) mirrorStartup?.manual(session.deviceKey)
    if (!(await screencast.closeSession(id))) await mirrorSessions.stop(id, 'gui')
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
    startup?.dispose()
    clearInterval(renewal); disposeIosSetup()
    screencast.dispose()
    void Promise.allSettled([mirrorSessions.dispose(), disposeTools?.()]).then(results => {
      for (const result of results) if (result.status === 'rejected') console.error('Device cleanup unconfirmed', result.reason)
    })
      .finally(() => { cleaned = true; app.quit() })
  })
}
