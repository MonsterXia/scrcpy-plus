// SPDX-License-Identifier: MIT
import { t } from 'common/util'

// Keep links fixed to the documentation as reviewed. An evidence timestamp
// belongs to the observation, a limit or untested entry to the source check.
const snapshot = 'cbb37599e90e7b5d4f9a22d35613d22f994f7269'
const review = { date: '2026-12-29', version: snapshot.slice(0, 8) }
const release = {
  date: '2026-12-18', version: '1.0.5 · eed06e2d',
  source: 'maintenance/release-1.0.5.md#三机真机回归',
}
const sourceRoot = 'https://github.com/MonsterXia/scrcpy-plus/blob/' + snapshot + '/docs/'
type Desktop = 'windows' | 'macos'
type System = 'android' | 'harmony' | 'ios'
type Connection = 'usb' | 'wireless'
type Feature = 'discovery' | 'mirror' | 'control' | 'tools' | 'runner'

interface RecordEntry {
  desktop: Desktop
  system: System
  connection: Connection
  features: Feature[]
  state: 'limited' | 'physical' | 'untested' | 'simulated'
  date: string
  version: string
  source: string
  finding: string
}

export function compatibilityRecords() {
  const rows: RecordEntry[] = [
    { desktop: 'windows', system: 'android', connection: 'usb', features: ['mirror', 'control'],
      state: 'simulated', date: '2026-12-29', version: t('compatAvdBase'),
      source: 'scrcpy-plus/android-avd-checks.md#usb-清单标签下的重连复测', finding: t('compatUsbSim') },
    { desktop: 'windows', system: 'android', connection: 'wireless', features: ['discovery', 'mirror', 'control'],
      state: 'simulated', date: '2026-12-29', version: 'b772ac19 · Android 16',
      source: 'scrcpy-plus/android-avd-checks.md#投屏与重连', finding: t('compatWirelessSim') },
    { desktop: 'windows', system: 'ios', connection: 'usb', features: ['control'],
      state: 'physical', date: '2026-12-04', version: '025d3b79',
      source: 'maintenance/ios-usb-wda.md#桌面拖动响应2026-12-04', finding: t('compatWindowsSwipe') },
    { desktop: 'macos', system: 'android', connection: 'usb', features: ['discovery', 'mirror', 'control'],
      state: 'physical', ...release, finding: t('compatMacAndroid') },
    { desktop: 'macos', system: 'harmony', connection: 'usb', features: ['mirror', 'control'],
      state: 'physical', ...release, finding: t('compatMacHarmony') },
    { desktop: 'macos', system: 'ios', connection: 'usb', features: ['mirror', 'control', 'runner'],
      state: 'physical', ...release, finding: t('compatMacIos') },
    { desktop: 'macos', system: 'android', connection: 'wireless', features: ['discovery', 'mirror', 'control'],
      state: 'untested', ...review, source: 'scrcpy-plus/android-wireless-mirroring.md',
      finding: t('compatWirelessUntested') },
  ]
  for (const desktop of ['windows', 'macos'] as const) {
    const current = { ...review, desktop }
    rows.push(
      { ...current, system: 'android', connection: 'wireless', features: ['tools'],
        state: 'limited', source: 'scrcpy-plus/android-wireless-mirroring.md#使用', finding: t('compatWirelessLimit') },
      { ...current, system: 'harmony', connection: 'wireless', features: ['discovery', 'mirror', 'control'],
        state: 'untested', source: 'maintenance/M2-5.md', finding: t('compatHdcUntested') },
      { ...current, system: 'ios', connection: 'usb', features: ['discovery'],
        state: 'untested', source: 'scrcpy-plus/ios-usb-wda.md#系统要求与升级', finding: t('compatNoRunner') },
      { ...current, system: 'ios', connection: 'usb', features: ['runner', 'mirror', 'control'],
        state: 'limited', source: 'scrcpy-plus/ios-usb-wda.md#系统要求与升级', finding: t('compatWdaLimit') },
    )
  }
  for (const system of ['android', 'harmony', 'ios'] as const) {
    rows.push({ ...release, desktop: 'windows', system, connection: 'usb', features: ['discovery', 'mirror', 'control'],
      state: 'untested', source: 'maintenance/release-1.0.5.md#签名与本地验收', finding: t('compatHosted') })
  }
  return rows.map(row => ({ ...row, url: sourceRoot + row.source }))
}

export type Filters = { desktop: Desktop | ''; system: System | ''; connection: Connection | ''; feature: Feature | '' }

export function compatibleRows({ desktop, system, connection, feature }: Filters) {
  return compatibilityRecords().filter(row => (!desktop || desktop === row.desktop) &&
    (!system || system === row.system) && (!connection || connection === row.connection) &&
    (!feature || row.features.includes(feature)))
}
