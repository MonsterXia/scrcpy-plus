// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFile, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { desktopProbeOptions } from './desktop-probe-profile.cjs'
import { overviewCommands, runDiscoveryProbe } from './harmony-discovery-proxy.mjs'
import { routeOverviewRequests, readOverviewTarget, validateOverview } from './harmony-overview-probe.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const require = createRequire(import.meta.url)

async function inputHashes(files) {
  const inputs = [
    'src/main/lib/hdc.ts', 'src/main/lib/hdc/finiteShell.ts', 'src/main/lib/hdc/parameters.ts',
    'src/main/lib/devices/index.ts', 'src/renderer/main/components/overview/Overview.tsx',
    'src/renderer/main/components/devices/deviceBrands.ts', 'src/renderer/main/store/index.ts',
    'src/preload/main.ts', 'script/lib/harmony-overview-session.mjs', 'script/lib/harmony-overview-probe.mjs',
    'script/lib/desktop-probe-profile.cjs', 'script/lib/harmony-discovery-proxy.mjs',
    'script/lib/harmony-target-probe.cjs', 'script/lib/live-probe-lifecycle.mjs',
    'dist/main/index.js', 'dist/preload/index.js', ...files,
  ]
  const hashes = {}
  const rendererRoot = path.join(root, 'dist/renderer')
  for (const entry of await readdir(rendererRoot, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) inputs.push(path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  }
  for (const file of inputs) {
    hashes[file] = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex')
  }
  return hashes
}

// Read both paths and compare stable fields. Never put the actual device
// details in evidence, including on failed assertions.
export async function readOverview(page, target, requests) {
  const start = Date.now()
  const before = requests.length
  const { direct, combined } = await page.evaluate(async ({ key, connectionGeneration }) => ({
    direct: await main.getHarmonyOverview(key),
    combined: await main.getDeviceOverview(key, connectionGeneration),
  }), target)
  assert.ok(combined)
  const checks = validateOverview(direct, combined)
  assert.deepEqual(requests.slice(before), [...overviewCommands, ...overviewCommands])
  return { details: combined, evidence: { elapsedMs: Date.now() - start, ...checks } }
}

export async function runOverviewProbe(report, { files, timeoutMs = 180_000, observe, onOutput }, verify) {
  report.hashes = await inputHashes(files)
  const launch = (profile, env) => electron.launch(desktopProbeOptions(profile, {
    executablePath: require('electron'), env, timeout: 30_000, args: [path.join(root, 'dist')],
  }))
  await runDiscoveryProbe(report, launch, async (application, proxy) => {
    const child = application.process()
    for (const stream of [child.stdout, child.stderr]) {
      if (onOutput) stream?.on('data', onOutput)
      else stream?.resume()
    }
    const page = await application.firstWindow({ timeout: 20_000 })
    page.setDefaultTimeout(25_000)
    await page.waitForURL('**/renderer/index.html')
    assert.ok(await realpath(fileURLToPath(page.url())) === await realpath(path.join(root, 'dist/renderer/index.html')))
    await page.locator('#panel-settings[aria-hidden="false"]').waitFor()
    const profile = await application.evaluate(({ app }) => app.getPath('userData'))
    assert.ok(await realpath(profile) === proxy.env.SCRCPY_PLUS_PROFILE)
    report.runtime = await application.evaluate(({ app }) => ({ packaged: app.isPackaged,
      electron: process.versions.electron, platform: process.platform, arch: process.arch }))
    await application.evaluate(routeOverviewRequests, {
      discoveryPort: Number(proxy.env.OHOS_HDC_SERVER_PORT), overviewPort: proxy.overviewPort,
    })
    await page.waitForFunction(async () => {
      const selected = await main.getMainStore('overviewTarget')
      const targets = await main.getMemStore('targets')
      return selected && targets?.some(device => device.key === selected.key && device.state === 'ready')
    }, null, { polling: 150, timeout: 20_000 })
    const target = await readOverviewTarget(page)
    await verify({ application, page, proxy, target })
    report.pageErrorCount = (await page.pageErrors()).length
    assert.equal(report.pageErrorCount, 0)
  }, timeoutMs, { overview: true, observe })
}
