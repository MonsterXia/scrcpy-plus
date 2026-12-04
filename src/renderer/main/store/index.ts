import { makeObservable, observable, runInAction } from 'mobx'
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
type TargetSlot = 'harmonyTarget' | 'mirrorTarget' | 'overviewTarget'
type StartupPreferences = Record<TargetSlot, ITarget | null> & {
  migrateMirror: boolean
  clearLegacyTarget: boolean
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
  private startupPreferences?: StartupPreferences

  constructor() {
    super()
    makeObservable(this, {
      targets: observable,
      harmonyTarget: observable,
      mirrorTarget: observable,
      overviewTarget: observable,
      targetsError: observable,
      discoveryErrors: observable,
      panel: observable,
      ready: observable,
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
    this.harmonyTarget = device
    void setMainStore('target', device)
  }

  selectMirrorTarget = (target: TargetSelection) => {
    const device = this.resolveTarget(target)
    if (device === undefined) return
    this.mirrorTarget = device
    void setMainStore('mirrorTarget', this.mirrorTarget)
  }

  selectOverviewTarget = (target: TargetSelection) => {
    const device = this.resolveTarget(target)
    if (device === undefined || (device && !isOverviewDevice(device))) return
    this.overviewTarget = device
    void setMainStore('overviewTarget', device)
    if (device && isHarmonyDevice(device)) this.selectTarget(device)
  }

  selectPanel(panel: string) {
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
    const startup = this.startupPreferences
    if (discovery !== this.latestDiscovery || (!this.ready && !startup)) return undefined

    const devices = inventory?.targets ?? []
    runInAction(() => {
      this.targets = devices
      this.targetsError = inventory === undefined
      this.discoveryErrors = inventory?.errors ?? []
      setMemStore('targets', devices)

      // A rejected discovery supplies no evidence about the saved startup choices.
      if (inventory || !startup) {
        this.reconcileTargets(devices, startup)
        this.startupPreferences = undefined
      }
      if (!this.ready) {
        this.selectPanel(this.panel)
        this.ready = true
      }
    })
    return inventory !== undefined
  }

  private reconcileTargets(devices: ITarget[], startup?: StartupPreferences) {
    if (startup?.clearLegacyTarget) void setMainStore('target', null)
    this.reconcile('harmonyTarget', devices.filter(isHarmonyDevice), this.selectTarget, startup?.harmonyTarget)
    this.reconcile('mirrorTarget', devices, this.selectMirrorTarget, startup?.mirrorTarget)
    if (startup?.migrateMirror && this.mirrorTarget && this.mirrorTarget.key === startup.mirrorTarget?.key) {
      void setMainStore('mirrorTarget', this.mirrorTarget)
    }

    const overview = startup ? startup.overviewTarget : this.overviewTarget
    this.reconcile('overviewTarget', devices.filter(isOverviewDevice), (replacement) => {
      if (overview?.platform === 'ios' && isToolPage(this.panel)) {
        this.selectPanel('overview')
      }
      this.selectOverviewTarget(replacement)
    }, overview)
  }

  private resolveTarget(target: TargetSelection) {
    return typeof target === 'string' ? this.targets.find((device) => device.key === target) : target
  }

  private reconcile(
    slot: TargetSlot,
    devices: ITarget[],
    replace: (device: ITarget | null) => void,
    previous = this[slot],
  ) {
    const current = devices.find((device) => device.key === previous?.key)
    if (current) {
      this[slot] = current
    } else if (previous || devices.length) {
      replace(devices[0] ?? null)
    }
  }

  private async restorePreferences() {
    const panel = await main.getMainStore('panel')
    if (panel) runInAction(() => { this.panel = restorePage(panel) })

    const legacyTarget: ITarget | null = await main.getMainStore('target')
    const mirror: ITarget | null = await main.getMainStore('mirrorTarget')
    const overview: ITarget | null = await main.getMainStore('overviewTarget')
    const harmony = legacyTarget && isHarmonyDevice(legacyTarget) ? legacyTarget : null

    // Keep persisted choices private until the newest discovery can reconcile them.
    this.startupPreferences = {
      harmonyTarget: harmony,
      mirrorTarget: mirror || legacyTarget || null,
      overviewTarget: overview && isOverviewDevice(overview) ? overview : harmony,
      migrateMirror: !mirror && !!legacyTarget,
      clearLegacyTarget: !!legacyTarget && !harmony,
    }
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
