import { action, makeObservable, observable, runInAction } from 'mobx'
import type { DeviceDiscovery, HarmonyTarget, HdcTarget, ITarget } from 'common/types'
import BaseStore from 'share/renderer/store/BaseStore'
import { setMemStore } from 'share/renderer/lib/util'
import { setMainStore } from '../../lib/util'
import { homePreferences, isOverviewDevice, isToolPage, restorePage, type HomePreferences, type WorkspacePage } from '../workspace'
import { Settings } from './settings'
import { Application } from './application'
import { Process } from './process'
import { Layout } from './layout'

type TargetSelection = ITarget | string | null
const selectionKeys = {
  harmonyTarget: 'target',
  mirrorTarget: 'mirrorTarget',
  overviewTarget: 'overviewTarget',
} as const
type TargetSlot = keyof typeof selectionKeys

async function persistSelection(name: string, value: unknown) {
  try { await setMainStore(name, value) }
  catch { console.warn('Could not persist the workspace selection', name) }
}

// Pre-multiplatform profiles stored HDC rows without a platform. Keep this
// conversion at the preference boundary; only a fresh discovery can select one.
function savedDevice(value: ITarget | HdcTarget | null): ITarget | null {
  if (!value || typeof value.key !== 'string') return null
  return 'platform' in value ? value : { ...value, platform: 'harmony' }
}

function isHarmonyDevice(target: ITarget): target is HarmonyTarget {
  return target.platform === 'harmony'
}

class Store extends BaseStore {
  targets: ITarget[] = []
  temporaryAndroid: ITarget[] = []
  harmonyTarget: ITarget | null = null
  mirrorTarget: ITarget | null = null
  overviewTarget: ITarget | null = null
  targetsError = false
  discoveryErrors: string[] = []
  panel: WorkspacePage = 'devices'
  firstMirrorOpen = false
  homePreferences = homePreferences()
  homeSaving = false
  homeSaveFailed = false
  private homeLoaded = false
  settings = new Settings()
  application = new Application()
  process = new Process()
  layout = new Layout()
  ready = false
  private latestDiscovery = 0
  private preferencesRestored = false
  private readonly unreadPreferences = new Set<string>()
  private panelSelected = false
  private iosToolsRoute: { key: string; interrupted: boolean } | undefined = undefined
  private readonly pendingTargets: Partial<Record<TargetSlot, ITarget>> = {}
  private migrateMirror = false
  private clearLegacyTarget = false

  constructor() {
    super()
    makeObservable<this, 'pendingTargets' | 'iosToolsRoute'>(this, {
      targets: observable,
      temporaryAndroid: observable.shallow,
      pendingTargets: observable.shallow,
      iosToolsRoute: observable.ref,
      harmonyTarget: observable,
      mirrorTarget: observable,
      overviewTarget: observable,
      targetsError: observable,
      discoveryErrors: observable,
      panel: observable,
      firstMirrorOpen: observable,
      setFirstMirrorOpen: action,
      homePreferences: observable.ref,
      homeSaving: observable,
      homeSaveFailed: observable,
      saveHomePreferences: action,
      ready: observable,
      selectHarmonyTarget: action,
      selectMirrorTarget: action,
      selectOverviewTarget: action,
      selectPanel: action,
    })

    main.on('changeTarget', this.refreshTargets)
    this.scheduleDiscovery()
    void this.restorePreferences()
  }

  get toolDevice(): ITarget | null {
    if (this.iosToolsInterrupted) return null
    const device = this.overviewTarget
    switch (device?.platform) {
      case 'ios':
        return null
      case 'android':
        return device.state && device.state !== 'ready' ? null : device
      case 'harmony':
      case undefined:
        return this.harmonyTarget
    }
  }

  selectHarmonyTarget = (target: HarmonyTarget | string | null) => {
    const device = this.resolveTarget(target)
    if (device === undefined || (device && !isHarmonyDevice(device))) return
    this.saveSelection('harmonyTarget', device)
  }

  selectMirrorTarget = (target: TargetSelection) => {
    const device = this.resolveTarget(target)
    if (device === undefined) return
    this.saveSelection('mirrorTarget', device)
  }

  selectOverviewTarget = (target: TargetSelection) => {
    const device = this.resolveTarget(target)
    if (device === undefined || (device && !isOverviewDevice(device))) return false
    if (this.iosToolsInterrupted && device?.state && device.state !== 'ready') return false
    this.iosToolsRoute = undefined
    this.saveSelection('overviewTarget', device)
    if (device && isHarmonyDevice(device)) this.selectHarmonyTarget(device)
    return true
  }

  get iosToolsInterrupted() {
    return this.iosToolsRoute?.interrupted === true
  }

  get overviewTargetIsFallback() {
    return !!this.overviewTarget && (this.iosToolsInterrupted || !!this.pendingTargets.overviewTarget)
  }

  confirmOverviewFallback = (key: string) => {
    if (!this.overviewTargetIsFallback || this.overviewTarget?.key !== key) return false
    return this.selectOverviewTarget(key)
  }

  async saveHomePreferences(next: HomePreferences) {
    if (!this.homeLoaded || this.homeSaving) return
    this.homeSaving = true
    this.homeSaveFailed = false
    const value = homePreferences(next)
    try {
      await setMainStore('homePreferences', value)
      runInAction(() => { this.homePreferences = value })
    } catch {
      runInAction(() => { this.homeSaveFailed = true })
    } finally {
      runInAction(() => { this.homeSaving = false })
    }
  }

  setFirstMirrorOpen(open: boolean) { this.firstMirrorOpen = open }

  selectPanel(panel: string) {
    this.panelSelected = true
    this.panel = restorePage(panel)
    if (this.iosToolsInterrupted) {
      this.iosToolsRoute = undefined
    } else if (this.iosToolsRoute && !isToolPage(this.panel)) {
      this.iosToolsRoute = undefined
      this.reconcile('overviewTarget', this.targets.filter(isOverviewDevice), this.discoveryErrors)
    }
    void persistSelection('panel', this.panel)
  }

  refreshTargets = async () => {
    const discovery = ++this.latestDiscovery
    let inventory: DeviceDiscovery | undefined
    try {
      inventory = await main.getDevices()
    } catch {
      // A failed discovery publishes an empty inventory and an error.
    }
    if (discovery !== this.latestDiscovery || !this.preferencesRestored) return undefined

    const devices = inventory?.targets ?? []
    runInAction(() => {
      this.targets = devices
      this.temporaryAndroid = inventory?.temporaryAndroid ?? []
      this.targetsError = inventory === undefined
      this.discoveryErrors = inventory?.errors ?? []
      void setMemStore('targets', devices)

      this.reconcileTargets(devices, inventory?.errors)
      if (!this.ready) {
        if (!this.panelSelected && !this.unreadPreferences.has('panel')) void persistSelection('panel', this.panel)
        this.ready = true
      }
    })
    return inventory !== undefined
  }

  private reconcileTargets(devices: ITarget[], failedBackends: string[] | undefined) {
    this.reconcile('mirrorTarget', devices, failedBackends)
    if (failedBackends !== undefined) {
      // Preserve a legacy non-Harmony pick under the mirror key before replacing
      // the tools preference, including when its backend is temporarily unavailable.
      if (this.migrateMirror) {
        void persistSelection('mirrorTarget', this.pendingTargets.mirrorTarget ?? this.mirrorTarget)
        this.migrateMirror = false
      }
      if (this.clearLegacyTarget) {
        void persistSelection('target', null)
        this.clearLegacyTarget = false
      }
    }
    this.reconcile('harmonyTarget', devices.filter(isHarmonyDevice), failedBackends)
    const overviewDevices = devices.filter(isOverviewDevice)
    const resumedIos = this.reconcileIosToolRoute(overviewDevices, failedBackends)
    this.reconcile('overviewTarget', overviewDevices, failedBackends, resumedIos)
  }

  private reconcileIosToolRoute(devices: ITarget[], failedBackends: string[] | undefined) {
    if (!isToolPage(this.panel)) return

    // The displayed iPhone may itself be a fallback for a different saved device.
    const displayed = this.overviewTarget ?? (!this.ready && !this.panelSelected
      ? this.pendingTargets.overviewTarget
      : undefined)
    const route = this.iosToolsRoute
    const key = route?.key ?? (displayed?.platform === 'ios' ? displayed.key : undefined)
    if (!key) return

    if (!failedBackends || failedBackends.includes('ios')) {
      if (!route?.interrupted) this.iosToolsRoute = { key, interrupted: true }
      return
    }

    const phone = devices.find((device) => device.platform === 'ios' && device.key === key)
    if (!phone) {
      this.iosToolsRoute = undefined
      this.selectPanel('overview')
    } else if (route) {
      if (route.interrupted) this.iosToolsRoute = { key, interrupted: false }
      return phone
    }
  }

  private resolveTarget(target: TargetSelection) {
    return typeof target === 'string' ? this.targets.find((device) => device.key === target) : target
  }

  private saveSelection(slot: TargetSlot, device: ITarget | null, automatic = false) {
    delete this.pendingTargets[slot]
    if (slot === 'mirrorTarget') this.migrateMirror = false
    this[slot] = device
    const key = selectionKeys[slot]
    if (!automatic) this.unreadPreferences.delete(key)
    if (!this.unreadPreferences.has(key)) void persistSelection(key, this[slot])
  }

  private reconcile(
    slot: TargetSlot,
    devices: ITarget[],
    failedBackends: string[] | undefined,
    resumedDevice?: ITarget,
  ) {
    const displayed = this[slot]
    const pending = this.pendingTargets[slot]
    const preferred = pending ?? displayed
    const match = (target: ITarget | null) => target && devices.find(
      (device) => device.key === target.key && device.platform === target.platform,
    )
    const fallback = resumedDevice ?? devices[0] ?? null

    // Only a fulfilled inventory can establish that a saved device was removed.
    if (preferred && (failedBackends === undefined || failedBackends.includes(preferred.platform))) {
      this.pendingTargets[slot] = preferred
      const current = match(displayed)
      const harmonyFallback = slot === 'overviewTarget' && fallback && isHarmonyDevice(fallback)
        ? this.harmonyTarget
        : null
      this[slot] = resumedDevice ?? current ?? harmonyFallback ?? fallback
      return
    }

    const matched = match(preferred)
    if (matched && resumedDevice && resumedDevice !== matched) {
      // Apply the saved choice when the resumed tool releases the displayed device.
      this.pendingTargets[slot] = matched
      this[slot] = resumedDevice
      return
    }
    delete this.pendingTargets[slot]
    if (matched) {
      this[slot] = matched
    } else if (preferred || fallback) {
      this.saveSelection(slot, fallback, true)
      if (slot === 'overviewTarget' && fallback && isHarmonyDevice(fallback) && !this.pendingTargets.harmonyTarget) {
        this.saveSelection('harmonyTarget', fallback, true)
      }
    }
  }

  private async restorePreferences() {
    // Failed reads must neither prevent discovery nor turn a temporary fallback
    // into a write over an unknown saved preference.
    const read = async (key: string) => {
      try { return await main.getMainStore(key) }
      catch {
        this.unreadPreferences.add(key)
        console.warn('Could not load the workspace preference', key)
        return null
      }
    }
    const [panel, prefs, dismissed] = await Promise.all([read('panel'), read('homePreferences'), read('firstMirrorDismissed')])
    runInAction(() => {
      // Returning profiles keep their existing page. The guide can always be opened explicitly.
      this.firstMirrorOpen = panel === undefined && !this.unreadPreferences.has('panel') &&
        !this.unreadPreferences.has('firstMirrorDismissed') && dismissed !== true
      this.homePreferences = homePreferences(prefs)
      this.homeLoaded = true
      const { start } = this.homePreferences
      if (!this.panelSelected) this.panel = start === 'last' ? restorePage(panel) : start
    })

    const legacyTarget = savedDevice(await read('target'))
    const mirror = savedDevice(await read('mirrorTarget'))
    const overview = savedDevice(await read('overviewTarget'))
    const harmony = legacyTarget && isHarmonyDevice(legacyTarget) ? legacyTarget : null
    const mirrorRead = !this.unreadPreferences.has('mirrorTarget')
    // Retain the only possible copy of an unmigrated mirror preference.
    if (!mirrorRead && legacyTarget && !harmony) this.unreadPreferences.add('target')

    // Keep persisted choices private until the newest discovery can reconcile them.
    runInAction(() => {
      this.pendingTargets.harmonyTarget = harmony ?? undefined
      this.pendingTargets.mirrorTarget = mirror || legacyTarget || undefined
      this.pendingTargets.overviewTarget = overview && isOverviewDevice(overview) ? overview : harmony ?? undefined
      this.migrateMirror = mirrorRead && !mirror && !!legacyTarget
      this.clearLegacyTarget = mirrorRead && !!legacyTarget && !harmony
      this.preferencesRestored = true
    })

    void this.refreshTargets()
  }

  private scheduleDiscovery() {
    setTimeout(async () => {
      await this.refreshTargets()
      this.scheduleDiscovery()
    }, 5000)
  }
}

export default new Store()
