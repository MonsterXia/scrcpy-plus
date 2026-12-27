import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'
import { runDiscoveryProbe, isolateOverview } from './harmony-discovery-proxy.mjs'
import zh from '../../src/common/langs/zh-CN.json' with { type: 'json' }
import { openDevicePicker, verifyHealthyRefresh, waitForSelection, isReady, assertConnected, assertFault } from './harmony-target-probe.cjs'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../..', import.meta.url))

export async function checkTargetRefresh(fault) {
  assert.ok(process.argv[2], 'Pass an evidence directory')
  const output = path.resolve(process.argv[2])
  const report = { fault, startupPanel: 'settings', platform: process.platform, arch: process.arch,
    sourceSha256: createHash('sha256').update(await readFile(path.join(root, 'src/main/lib/hdc.ts'))).digest('hex'),
    realDevice: null, syntheticFault: false, recovered: false, passed: false }
  try {
    await runDiscoveryProbe(report, (profile, env) => electron.launch({
      executablePath: require('electron'), env,
      args: [path.join(root, 'dist'), `--user-data-dir=${profile}`], timeout: 30_000,
    }), async (application, proxy) => {
      const child = application.process()
      child.stdout?.resume()
      child.stderr?.resume()
      const page = await application.firstWindow({ timeout: 20_000 })
      page.setDefaultTimeout(15_000)
      await isolateOverview(application, page)
      report.overviewDetailsStubbed = true
      const { picker, overview, refresh } = await openDevicePicker(page)
      const initial = await waitForSelection(picker, isReady)
      initial.ipcTargets = await page.evaluate(() => main.getHarmonyTargets())
      assertConnected(initial)
      assert.equal(initial.ipcTargets.length, 1)
      assert.equal(initial.select.deviceCount, 1, 'Only one selectable device expected')
      const [item] = initial.ipcTargets
      report.realDevice = {
        count: initial.ipcTargets.length, transport: item.key.includes(':') ? 'network' : 'USB',
        softwareVersion: item.ohosVersion, apiVersion: item.sdkVersion,
        selectedMatches: initial.selected.key === item.key,
        optionMatches: initial.select.value === item.key,
      }
      assert.ok(report.realDevice.softwareVersion)
      await verifyHealthyRefresh(page, refresh, zh.targetRefreshed)
      proxy.inject(fault)
      await refresh.click()
      const failed = await waitForSelection(picker, ({ rendererTargets, select }) => fault === 'enumeration'
        ? !rendererTargets.length && select.disabled
        : rendererTargets[0]?.state === 'unavailable')
      assert.equal(report.syntheticFault, true)
      assertFault(fault, item.key, failed, await page.evaluate(() => main.getDevices()))
      await assert.rejects(page.evaluate(() => main.getHarmonyTargets()), fault === 'enumeration'
        ? /Failed to list HDC targets/ : /No HDC target parameters could be read/)
      if (fault === 'enumeration') {
        await overview.getByRole('heading', { name: zh.targetNotConnected, exact: true }).waitFor()
        await page.locator('[data-navigation="devices"]').click()
        await page.locator('#panel-devices[aria-hidden="false"] [role="status"]').filter({ hasText: /harmony/ }).waitFor()
        await openDevicePicker(page)
      } else {
        await overview.getByText(zh.plusMetadataHint, { exact: true }).waitFor()
      }
      proxy.inject()
      await refresh.click()
      const recovered = await waitForSelection(picker, state => isReady(state, item.key))
      recovered.ipcTargets = await page.evaluate(() => main.getHarmonyTargets())
      assertConnected(recovered)
      assert.equal(recovered.ipcTargets.length, 1)
      report.recovered = true
      report.pageErrorCount = (await page.pageErrors()).length
      assert.equal(report.pageErrorCount, 0)
    })
    report.passed = true
  } catch (error) {
    report.errorClass = error.name
    report.failureLine = error.stack?.match(/check-target-[^:]+:(\d+):/)?.[1]
    // Deliberately omit raw errors/IPC values/console logs from the report.
    report.failure = 'Verification assertion or runtime operation failed'
    process.exitCode = 1
  } finally {
    await mkdir(output, { recursive: true })
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify(report))
  }
}
