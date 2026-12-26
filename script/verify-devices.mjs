// SPDX-License-Identifier: MIT
import { createRequire } from 'node:module'
import { access, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { closeOwnedApplication } from './lib/live-probe-lifecycle.mjs'
import { check, loadPackages, local, options, root, targets } from '../test/device-regression/config.mjs'
import { createClient } from '../test/device-regression/client.mjs'
import { Device } from '../test/device-regression/device.mjs'
import { progress, summary, watchCancellation, withCleanup } from '../test/device-regression/result.mjs'
import { until } from '../test/device-regression/observations.mjs'

const require = createRequire(import.meta.url)
const usage = `npm run verify:devices -- [--platform android|ios|harmony] [--config FILE]
  --plan      Show coverage without starting Electron or accessing devices
  --list      Print connected device keys locally for configuration
  (default)   Check selected devices, CLI, MCP and inventories without device writes
  --run       Install, operate and uninstall only the selected SP Check fixtures
  --replug    With --run, prompt for USB replug and check Harmony HDC recovery
  --workflows  Parallel SP Check actions, assertions and recording/replay on two or more explicit platforms
  --phone-mcp  With --platform android and --run or --plan, test only SP Check tap and typing via simple MCP
  --ios-stability  With --platform ios and --run or --plan, add rotation and sustained mirroring checks
In an interactive terminal, enter q and press Enter to cancel after the current step.
Ctrl+C can interrupt cleanup. Inspect the report and devices before retrying.
See test/device-regression/README.md. Use dedicated, unlocked test devices only.`

async function readConfig(flags) {
  try {
    return JSON.parse(await readFile(flags.config, 'utf8'))
  } catch (e) {
    if (flags.list && e.code === 'ENOENT') return {}
    throw Error('Provide a valid local.json. See test/device-regression/README.md')
  }
}

async function desktop(config, scratch, step, execute) {
  if (config.profile) check(path.isAbsolute(config.profile), 'Use an absolute test profile path')
  if (config.app) check(path.isAbsolute(config.app), 'Use an absolute executable path')
  const profile = config.profile || path.join(scratch, 'profile')
  const env = { ...process.env, SCRCPY_PLUS_PROFILE: profile, SCRCPY_PLUS_WDA_MODE: 'external' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    executablePath: config.app || require('electron'), args: config.app ? [] : [root],
    cwd: root, env, timeout: 30000,
  })
  const child = app.process()
  await withCleanup(async () => {
    const page = await app.firstWindow({ timeout: 20000 })
    page.setDefaultTimeout(15000)
    await page.locator('[data-workspace] [data-action="settings"]:enabled').waitFor()
    const actual = await app.evaluate(({ app }) => ({
      pid: process.pid, profile: app.getPath('userData'), version: app.getVersion(),
    }))
    check(actual.version === require('../package.json').version &&
      await realpath(actual.profile) === await realpath(profile), 'Unexpected desktop profile or version')
    const client = createClient(profile, scratch)
    await withCleanup(async () => {
      const status = await client.cli('doctor')
      check(status.wdaMode === 'external', 'Rebuild the desktop with external WDA support')
      check(status.pid === actual.pid && status.ready && status.instanceId, 'Wrong CLI instance')
      await client.connect()
      client.sameInstance = async () => {
        const peer = await client.tool('doctor')
        check(peer.ready && peer.wdaMode === 'external' && peer.pid === actual.pid && peer.instanceId === status.instanceId,
          'Desktop restarted or wrong MCP instance')
      }
      await client.sameInstance()
      await execute({ app, page, client, profile })
    }, client.close)
  }, () => step('desktop shutdown', async () => {
    await closeOwnedApplication(app)
    check(child.exitCode === 0, 'Abnormal Electron shutdown (' + (child.signalCode ?? child.exitCode) + ')')
  }))
}

async function main() {
  const flags = options(process.argv.slice(2))
  if (flags.help) return console.log(usage)
  if (flags.plan) {
    console.log('Offline plan only. No device checks performed.')
    if (flags.workflows) {
      console.log(flags.selected.join(' + '), 'SP Check only / install / parallel observe and tap / assertions / failure isolation / MCP record and replay / CLI and desktop assertions / desktop record and replay / uninstall / inventory')
      return
    }
    if (flags.phoneMcp) {
      console.log('android SP Check only / install / launch / embedded MCP numbered image / tap / text / disconnect / uninstall / inventory')
      return
    }
    for (const p of flags.selected) {
      console.log(p, 'install / launch / tap / frames / uninstall / inventory')
      console.log(p, p === 'ios' ? 'rotation / swipe / scroll / text and keys' :
        'upgrade / cache when supported / data / CLI and MCP WebViews')
      console.log(p, { android: 'overview', harmony: 'remote / application panel', ios: 'WDA required' }[p])
    }
    if (flags.selected.length > 1) console.log('multi-device mirror layout')
    if (flags.iosStability) console.log('ios 2 minutes portrait / 24 rotations / keyboard / 30 minutes continuous mirroring')
    if (flags.selected.includes('harmony')) console.log('optional HDC reconnect (operator verifies physical USB)')
    return
  }
  const config = await readConfig(flags)
  const selected = flags.list ? [] : targets(config, flags.platform)
  check(!flags.replug || selected.some(t => t.platform === 'harmony'), 'Configure a Harmony test device')
  const packages = new Map()
  if (flags.run) {
    for (const t of selected) packages.set(t.key, await loadPackages(t))
  }
  const needed = ['cli/index.cjs', 'cli/mcp.cjs']
  if (!config.app) needed.push('main/index.js', 'preload/index.js', 'renderer/index.html', 'resources/hdc')
  for (const item of needed) {
    await access(path.join(root, 'dist', item)).catch(() => {
      throw Error('Missing dist/' + item + '. Run npm run build and npm run build:cli')
    })
  }
  const report = { started: new Date(), mode: flags.run ? 'live' : flags.list ? 'list' : 'preflight',
    platforms: selected.map(t => t.platform), steps: [], passed: false }
  const record = progress(report, flags.list ? undefined : path.join(local, 'reports'))
  if (record.file) console.log('Report:', path.relative(root, record.file))
  const { step, teardown } = record
  const stopWatching = flags.list ? undefined : watchCancellation(record)
  try {
    const scratch = await mkdtemp(path.join(await realpath(tmpdir()), 'sp-regression-'))
    await withCleanup(() => desktop(config, scratch, teardown, async context => {
      const { client } = context
      if (flags.list) {
        const inventory = await client.cli('devices.list')
        for (const d of inventory.devices) {
          if (flags.selected.includes(d.platform)) console.log(d.platform, d.state, JSON.stringify(d.key))
        }
        check(!inventory.errors.some(e => flags.selected.includes(e.platform)), 'Device discovery failed')
        return
      }
      const devices = selected.map(t => new Device(t, packages.get(t.key), client, { iosStability: flags.iosStability }))
      await until(async () => {
        const { devices: found } = await client.cli('devices.list')
        return devices.every(d => found.some(row => row.key === d.device && row.state === 'ready'))
      }, 'selected devices', 25000, 900)
      for (const d of devices) {
        await step(d.platform + ' preflight', () => d.preflight())
      }
      check(!(await client.cli('sessions.list')).some(s => s.state !== 'stopped'),
        'Use an idle dedicated desktop')
      if (!flags.run) return
      if (flags.workflows) {
        const { runWorkflows } = await import('../test/device-regression/workflows.mjs')
        report.workflows = []
        return runWorkflows({ ...context, devices, step, teardown, metrics: report.workflows })
      }
      if (flags.phoneMcp) {
        const { runPhoneMcp } = await import('../test/device-regression/phone-mcp.mjs')
        return runPhoneMcp({ ...context, devices, step, teardown })
      }
      const { run } = await import('../test/device-regression/runner.mjs')
      await run({ ...context, devices, step, teardown, replug: flags.replug, iosStability: flags.iosStability })
    }), () => rm(scratch, { force: true, recursive: true, maxRetries: 5 }))
  } catch (error) {
    report.errors = summary(error)
    throw error
  } finally {
    stopWatching?.()
    record.finish()
  }
  if (!flags.list) console.log(flags.run ? 'PASS live run and cleanup' : 'Preflight OK. No device writes requested.')
}

main().catch(error => {
  function show(e) {
    console.error(e.message)
    if (e instanceof AggregateError) e.errors.forEach(show)
  }
  console.error('Verification stopped')
  show(error)
  process.exitCode = 1
})
