import { action, makeObservable, observable, runInAction } from 'mobx'
import type { DeviceDiscovery, ITarget } from 'common/types'
import BaseStore from 'share/renderer/store/BaseStore'
import { setMemStore } from 'share/renderer/lib/util'
import { setMainStore } from '../../lib/util'
import { isOverviewDevice, isToolPage, restorePage, type WorkspacePage } from '../workspace'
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

function backend(target: ITarget) {
  return target.platform || 'harmony'
}

function isHarmonyDevice(target: ITarget) {
  return !target.platform || target.platform === 'harmony'
}

class Store extends BaseStore {
  targets: ITarget[] = []
  harmonyTarget: ITarget | null = null
  mirrorTarget: ITarget | null = null
  overviewTarget: ITarget | null = null
  targetsError = false
  discoveryErrors: string[] = []
  panel: WorkspacePage = 'devices'
  settings = new Settings()
  application = new Application()
  process = new Process()
  layout = new Layout()
  ready = false
  private latestDiscovery = 0
  private preferencesRestored = false
  private panelSelected = false
  private interruptedIosToolsKey?: string
  private readonly pendingTargets: Partial<Record<TargetSlot, ITarget>> = {}
  private migrateMirror = false
  private clearLegacyTarget = false

  constructor() {
    super()
    makeObservable<this, 'pendingTargets'>(this, {
      targets: observable,
      pendingTargets: observable.shallow,
      harmonyTarget: observable,
      mirrorTarget: observable,
      overviewTarget: observable,
      targetsError: observable,
      discoveryErrors: observable,
      panel: observable,
      ready: observable,
      selectTarget: action,
      selectMirrorTarget: action,
      selectOverviewTarget: action,
      selectPanel: action,
    })

    main.on('changeTarget', this.refreshTargets)
    this.scheduleDiscovery()
    void this.restorePreferences()
  }

  get target(): ITarget | null {
    const device = this.overviewTarget
    switch (device?.platform) {
      case 'ios':
        return null
      case 'android':
        return device.state && device.state !== 'ready' ? null : device
      default:
        return this.harmonyTarget
    }
  }

  selectTarget = (target: TargetSelection) => {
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
    if (device === undefined || (device && !isOverviewDevice(device))) return
    this.saveSelection('overviewTarget', device)
    if (device && isHarmonyDevice(device)) this.selectTarget(device)
  }

  get overviewTargetIsFallback() {
    return !!this.overviewTarget && !!this.pendingTargets.overviewTarget
  }

  confirmOverviewFallback = (key: string) => {
    if (!this.overviewTargetIsFallback || this.overviewTarget?.key !== key) return false
    this.selectOverviewTarget(key)
    return true
  }

  selectPanel(panel: string) {
    this.panelSelected = true
    this.interruptedIosToolsKey = undefined
    this.panel = restorePage(panel)
    void setMainStore('panel', this.panel)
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
      this.targetsError = inventory === undefined
      this.discoveryErrors = inventory?.errors ?? []
      setMemStore('targets', devices)

      this.reconcileTargets(devices, inventory?.errors)
      if (!this.ready) {
        if (!this.panelSelected) void setMainStore('panel', this.panel)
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
        void setMainStore('mirrorTarget', this.pendingTargets.mirrorTarget ?? this.mirrorTarget)
        this.migrateMirror = false
      }
      if (this.clearLegacyTarget) {
        void setMainStore('target', null)
        this.clearLegacyTarget = false
      }
    }
    this.reconcile('harmonyTarget', devices.filter(isHarmonyDevice), failedBackends)
    this.reconcile('overviewTarget', devices.filter(isOverviewDevice), failedBackends)
  }

  private resolveTarget(target: TargetSelection) {
    return typeof target === 'string' ? this.targets.find((device) => device.key === target) : target
  }

  private saveSelection(slot: TargetSlot, device: ITarget | null) {
    delete this.pendingTargets[slot]
    if (slot === 'mirrorTarget') this.migrateMirror = false
    if (slot === 'overviewTarget') this.interruptedIosToolsKey = undefined
    this[slot] = device
    void setMainStore(selectionKeys[slot], this[slot])
  }

  private reconcile(slot: TargetSlot, devices: ITarget[], failedBackends: string[] | undefined) {
    const displayed = this[slot]
    const pending = this.pendingTargets[slot]
    const preferred = pending ?? displayed
    const match = (target: ITarget | null) => target && devices.find(
      (device) => device.key === target.key && backend(device) === backend(target),
    )
    const fallback = devices[0] ?? null
    const previouslySelected = displayed ?? (!this.ready && !this.panelSelected ? preferred : null)

    // Only a fulfilled inventory can establish that a saved device was removed.
    if (preferred && (failedBackends === undefined || failedBackends.includes(backend(preferred)))) {
      this.pendingTargets[slot] = preferred
      const current = match(displayed)
      const harmonyFallback = slot === 'overviewTarget' && fallback && isHarmonyDevice(fallback)
        ? this.harmonyTarget
        : null
      if (slot === 'overviewTarget' && !current) {
        if (failedBackends !== undefined) {
          this.leaveIosTools(previouslySelected)
        } else if (previouslySelected?.platform === 'ios' && previouslySelected.key === preferred.key && isToolPage(this.panel)) {
          // The tools route still belongs to this iPhone until discovery can verify it.
          this.interruptedIosToolsKey = preferred.key
        }
      }
      this[slot] = current ?? harmonyFallback ?? fallback
      return
    }

    const matched = match(preferred)
    delete this.pendingTargets[slot]
    if (matched) {
      if (slot === 'overviewTarget') this.interruptedIosToolsKey = undefined
      this[slot] = matched
    } else if (preferred || fallback) {
      if (slot === 'overviewTarget') {
        const interrupted = pending?.key === this.interruptedIosToolsKey ? pending : undefined
        this.leaveIosTools(interrupted ?? previouslySelected)
      }
      this.saveSelection(slot, fallback)
      if (slot === 'overviewTarget' && fallback && isHarmonyDevice(fallback) && !this.pendingTargets.harmonyTarget) {
        this.selectTarget(fallback)
      }
    }
  }

  private leaveIosTools(target: ITarget | null) {
    if (target?.platform === 'ios' && isToolPage(this.panel)) this.selectPanel('overview')
  }

  private async restorePreferences() {
    const panel = await main.getMainStore('panel')
    if (panel && !this.panelSelected) runInAction(() => { this.panel = restorePage(panel) })

    const legacyTarget: ITarget | null = await main.getMainStore('target')
    const mirror: ITarget | null = await main.getMainStore('mirrorTarget')
    const overview: ITarget | null = await main.getMainStore('overviewTarget')
    const harmony = legacyTarget && isHarmonyDevice(legacyTarget) ? legacyTarget : null

    // Keep persisted choices private until the newest discovery can reconcile them.
    runInAction(() => {
      this.pendingTargets.harmonyTarget = harmony ?? undefined
      this.pendingTargets.mirrorTarget = mirror || legacyTarget || undefined
      this.pendingTargets.overviewTarget = overview && isOverviewDevice(overview) ? overview : harmony ?? undefined
      this.migrateMirror = !mirror && !!legacyTarget
      this.clearLegacyTarget = !!legacyTarget && !harmony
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
