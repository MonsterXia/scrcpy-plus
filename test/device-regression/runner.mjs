// SPDX-License-Identifier: MIT
import { check } from './config.mjs'
import { Desktop } from './desktop.mjs'
import { until } from './observations.mjs'
import { framesAndTap, keyboard, replugHarmony, rotateIphone, storage, webviews } from './scenarios.mjs'

// This client is unique to the run. Include leases acquired before a lost
// sessions.start response, but never repeat an unconfirmed release/uninstall.
export async function cleanup(client, devices, step) {
  const errors = []
  async function attempt(name, operation) {
    try { await step(name, operation) }
    catch (error) { errors.push(error) }
  }
  await attempt('reconcile owned leases', async () => {
    await client.sameInstance()
    const leases = await client.cli('sessions.leases')
    for (const lease of leases) {
      const phone = devices.find(d => d.device === lease.deviceKey)
      check(phone && (!phone.lease || (phone.lease.leaseId === lease.leaseId &&
        phone.lease.sessionId === lease.sessionId)), 'Unexpected lease')
      phone.lease = lease
    }
    for (const d of devices) {
      if (d.lease && d.lease.leaseId !== d.releaseSent && !leases.some(l => l.leaseId === d.lease.leaseId)) {
        d.lease = undefined
      }
    }
  })
  for (const phone of devices.slice().reverse()) {
    if (phone.lease && phone.lease.leaseId !== phone.releaseSent) {
      await attempt(phone.platform + ' release', () => phone.release())
    }
    // A backend can finish closing after the release deadline. Preserve the
    // failed step, observe the same lease and never send release a second time.
    if (phone.lease && phone.lease.leaseId === phone.releaseSent) {
      await attempt(phone.platform + ' confirm delayed release', async () => {
        const { leaseId, sessionId } = phone.lease
        await until(async () => {
          await client.sameInstance()
          const leases = await client.cli('sessions.leases')
          if (leases.some(row => row.leaseId === leaseId || row.deviceKey === phone.device)) return false
          const sessions = (await client.cli('sessions.list')).filter(s => s.deviceKey === phone.device)
          return sessions.some(s => s.sessionId === sessionId) && sessions.every(s => s.state === 'stopped')
        }, 'confirmed mirror shutdown', 15000, 700)
        phone.lease = undefined
      })
    }
    if (phone.installed && !phone.uninstallSent && !phone.lease) {
      await attempt(phone.platform + ' remove owned fixture', () => phone.appAction('uninstall'))
    }
    await attempt(phone.platform + ' original inventory', () => phone.inventory(false))
  }
  await attempt('no remaining leases', async () => {
    check(!(await client.cli('sessions.leases')).length, 'Unreleased mirror')
  })
  if (errors.length) throw new AggregateError(errors, 'Cleanup incomplete. Inspect test devices before rerunning')
}

export async function run(context) {
  const { devices, client, step, teardown, replug } = context
  const desktop = new Desktop(context)
  const errors = []
  try {
    await desktop.remember()
    const active = []
    for (const phone of devices) {
      const p = phone.platform
      await step(p + ' install and launch', async () => {
        await phone.install(0)
        await phone.launch()
      })
      if (p !== 'ios') await storage(phone, step)
      await step(p + ' mirror and tap', async () => {
        await phone.start()
        await framesAndTap(phone)
      })
      if (p === 'ios' && context.iosStability) {
        const { runIosStability } = await import('./ios-stability.mjs')
        await runIosStability(context, phone)
      } else if (p === 'ios') {
        await step('ios landscape and rotation acknowledgement', () => rotateIphone(phone))
        await step('ios CLI and MCP text and keys', () => keyboard(phone))
      } else {
        await step(p + ' CLI and MCP WebViews', () => webviews(phone))
        if (p === 'android') await step('android overview', () => desktop.overview(phone))
        if (p === 'harmony') await step('harmony remote', () => desktop.remote(phone))
      }
      active.push(phone)
      if (active.length > 1) {
        await step(active.length + ' mirror layouts', () => desktop.layouts(active))
      }
    }
    if (replug) await step('harmony JPEG HDC disconnect and reconnect', () => replugHarmony(devices, desktop))
    for (const phone of devices.slice().reverse()) {
      await step(phone.platform + ' release', () => phone.release())
      if (phone.platform === 'harmony') {
        await step('harmony MCP uninstall and panel refresh', () => desktop.uninstallHarmony(phone))
      } else {
        await step(phone.platform + ' uninstall', () => phone.appAction('uninstall'))
      }
    }
  } catch (error) {
    errors.push(error)
  } finally {
    try { await cleanup(client, devices, teardown) } catch (error) { errors.push(error) }
    try { await teardown('restore workspace', () => desktop.restore()) } catch (error) { errors.push(error) }
  }
  if (errors.length) throw new AggregateError(errors, 'One or more device checks failed')
}
