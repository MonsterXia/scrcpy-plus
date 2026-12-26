// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { check, selectedDevice, verifyPackage } from './config.mjs'
import { frameOf, layoutOf, pointFor, until } from './observations.mjs'

export function checkInventory(before, after, bundle, installed) {
  const expected = installed ? [...before, bundle] : [...before]
  check(after.length === expected.length && new Set(after).size === after.length &&
    expected.every(name => after.includes(name)), 'Unexpected application inventory change')
}

export class Device {
  constructor(target, packages, client, { iosStability = false } = {}) {
    this.target = target
    this.platform = target.platform
    this.bundle = target.bundle
    this.device = target.key
    this.packages = packages
    this.client = client
    this.cli = client.cli
    this.promptTimeoutMs = iosStability && this.platform === 'ios' ? 300000 : 90000
  }

  call(operation, params = {}) {
    return this.cli(operation, { device: this.device, ...params })
  }

  packageCall(operation, params = {}, channel = 'cli') {
    const args = { device: this.device, ...params }
    if (this.platform === 'android') {
      check(/^(0|[1-9]\d*)$/.test(this.user) && Number(this.user) <= 2147483647, 'Android user unavailable')
      args.androidUserId = Number(this.user)
    }
    return this.client[channel]('apps.' + operation, args)
  }

  async shell(command) {
    const result = await this.call('shell.run', { command })
    check(result.exitCode === 0 && !result.truncated, 'Device query failed')
    return result.output.trim()
  }

  async preflight() {
    await this.client.sameInstance()
    selectedDevice(await this.cli('devices.list'), this.target)
    const target = await this.call('devices.capabilities')
    check(target.key === this.device && target.platform === this.platform, 'Capabilities mismatch')
    for (const operation of ['sessions.start', 'apps.install', 'apps.uninstall', 'layout.dump', 'apps.top']) {
      check(target.capabilities[operation]?.available, operation + ' unavailable')
    }
    if (this.platform === 'android') {
      this.user = await this.shell('am get-current-user')
      check(/^\d+$/.test(this.user), 'Android current user unavailable')
    }
    if (this.platform === 'ios') await this.call('apps.top') // Check existing WDA before writes.
    this.baseline = await this.packageCall('list')
    this.userApps = await this.packageCall('list', { userOnly: true })
    check(!this.baseline.includes(this.bundle) && !this.userApps.includes(this.bundle),
      'Test bundle already installed. Refusing to replace it')
    check(this.baseline.length > 0 && this.userApps.every(id => this.baseline.includes(id)),
      'Inconsistent application inventory')
  }

  async inventory(installed) {
    checkInventory(this.baseline, await this.packageCall('list'), this.bundle, installed)
    checkInventory(this.userApps, await this.packageCall('list', { userOnly: true }), this.bundle, installed)
  }

  async guard(expectedGeneration) {
    await this.client.sameInstance()
    const target = selectedDevice(await this.cli('devices.list'), this.target)
    if (expectedGeneration !== undefined) {
      check(target.connectionGeneration === expectedGeneration, 'Harmony connection changed during replug')
    }
    if (this.platform === 'android') {
      check(await this.shell('am get-current-user') === this.user, 'Android user changed')
    }
  }

  async requireIdle(releasedSession = this.lastSession) {
    check(!this.shared, 'Another client used the test mirror. Inspect the fixture before cleanup')
    const sessions = (await this.cli('sessions.list')).filter(s => s.deviceKey === this.device)
    if (sessions.some(s => s.state !== 'stopped')) {
      this.shared = true
      check(false, 'Another mirror is active on the test device')
    }
    check(!releasedSession || sessions.some(s => s.sessionId === releasedSession),
      'Previous session shutdown was not confirmed')
  }

  async identity(version = this.installed) {
    check(version, 'No confirmed test installation')
    const info = await this.packageCall('info', { bundle: this.bundle })
    check(!info.system && info.bundleName === this.bundle && info.label === 'SP Check' &&
      info.versionName === version, 'Test application identity changed')
    if (this.platform === 'android') {
      check(info.mainAbility?.startsWith(this.bundle + '/') && info.mainAbility.endsWith('.MainActivity'),
        'Unexpected Android activity')
    }
    if (this.platform === 'harmony') check(info.mainAbility === 'EntryAbility', 'Unexpected ability')
    return info
  }

  async install(index) {
    const pkg = this.packages[index]
    check(!this.lease && (index === 0 ? !this.installed : this.installed === this.packages[0].version),
      'Unexpected installation state')
    await this.guard()
    await this.inventory(index !== 0)
    if (index) await this.identity()
    await verifyPackage(pkg)
    await this.requireIdle()
    const result = await this.packageCall('install', { path: pkg.file })
    check(result.completed, 'Installation was not confirmed')
    await this.identity(pkg.version)
    this.installed = pkg.version
    check(result.cleanupConfirmed !== false, 'Package staging cleanup was not confirmed')
    await this.inventory(true)
  }

  async appAction(operation, channel = 'cli') {
    check(!this.lease && !this.uninstallSent, 'Release session before modifying test app')
    await this.guard()
    const info = await this.identity()
    await this.requireIdle()
    const args = { bundle: this.bundle }
    if (operation === 'start' && this.platform !== 'ios') args.ability = info.mainAbility
    if (operation === 'uninstall') this.uninstallSent = true
    const result = await this.packageCall(operation, args, channel)
    check(result.completed, 'Application operation unconfirmed')
    if (operation === 'uninstall') {
      this.installed = undefined
      await this.inventory(false)
    }
  }

  async launch({ waitForPrompt = this.platform === 'ios' } = {}) {
    await this.appAction('start')
    await delay(1000)
    let reminded = false
    const top = await until(async () => {
      const value = await this.call('apps.top')
      if (waitForPrompt && value.name !== this.bundle && !reminded) {
        console.log('Waiting for SP Check on ' + this.platform + '. Unlock the phone and check for a system prompt.')
        reminded = true
      }
      return value.name === this.bundle && Number(value.pid) > 0 && value
    }, 'test application foreground', waitForPrompt ? this.promptTimeoutMs : 20000, 750)
    this.pid = Number(top.pid)
    if (this.platform === 'android') {
      this.size = (await this.shell('wm size')).match(/(?:Physical|Override) size: \d+x\d+/g)
        ?.at(-1).match(/\d+/g).map(Number)
      check(this.size?.length === 2, 'Unknown Android display size')
    }
    return this.layout()
  }

  async foreground(waitForPrompt = false) {
    // During a keyboard transition XCTest can briefly report the system UI.
    // Only observe until the *same* app and PID return. No write is retried.
    let reported = false
    await until(async () => {
      const top = await this.call('apps.top')
      if (top.name === this.bundle) {
        check(Number(top.pid) === this.pid && this.pid > 0, 'Test application restarted')
        return true
      }
      if (waitForPrompt && !reported && top.name?.toLowerCase() === 'com.apple.springboard') {
        console.log('iOS system UI is in front. Check the device for an SP Check prompt. No input sent.')
        reported = true
      }
      return false
    }, 'the original fixture in foreground', waitForPrompt ? this.promptTimeoutMs : 3500, waitForPrompt ? 900 : 400)
  }

  async layout(waitForPrompt = false) {
    await this.foreground(waitForPrompt)
    const result = await this.call('layout.dump')
    check(!result.truncated, 'Incomplete layout')
    return layoutOf(this.target, result.bytes, this.size)
  }

  async start(expectedGeneration) {
    await this.guard(expectedGeneration)
    await this.foreground()
    check(!this.lease, 'Already acquired a mirror')
    this.lease = await this.call('sessions.start')
    const { sessionId: session, leaseId, created, deviceKey } = this.lease
    check(session && leaseId && deviceKey === this.device, 'Missing or mismatched mirror lease')
    this.lastSession = session
    if (created !== true) {
      this.shared = true
      check(false, 'Another client created the mirror')
    }
    const state = await this.cli('sessions.wait', { session, state: 'running' })
    check(state.state === 'running' && state.deviceKey === this.device, 'Wrong running session')
  }

  async release() {
    if (!this.lease) return
    const { leaseId, sessionId } = this.lease
    const owned = await this.cli('sessions.leases')
    if (owned.some(r => r.leaseId === leaseId && r.sessionId === sessionId && r.deviceKey === this.device)) {
      this.releaseSent = leaseId
      const released = await this.cli('sessions.release', { lease: leaseId })
      check(released.sessionId === sessionId && released.deviceKey === this.device, 'Unexpected released session')
      if (released.state !== 'stopped') this.shared = true
    }
    check(!(await this.cli('sessions.leases')).some(r => r.leaseId === leaseId), 'Lease still active')
    this.lease = undefined
    await this.requireIdle(sessionId)
  }

  async frame(afterAction) {
    const args = { session: this.lease.sessionId }
    if (afterAction) args.afterAction = afterAction
    return frameOf(await this.cli('screen.capture', args))
  }

  async input(operation, args, { rotation = false, channel = 'cli', waitForPrompt = false, expectedGeneration } = {}) {
    await this.foreground()
    // The positioning frame and the foreground read can span another USB mode change.
    if (expectedGeneration !== undefined) await this.guard(expectedGeneration)
    const result = await this.client[channel]('input.' + operation, {
      session: this.lease.sessionId, ...args,
    })
    check(result.observationToken, 'Missing input acknowledgement')
    // Rotation may replace the old geometry. Never replay the tap.
    if (!rotation) await this.frame(result.observationToken)
    await delay(rotation ? 1600 : 750)
    return this.layout(waitForPrompt)
  }

  async tap(name, options) {
    const ui = await this.layout()
    const frame = await this.frame()
    return this.input('tap', { frame: frame.frameId, ...pointFor(ui, frame, name) }, options)
  }
}
