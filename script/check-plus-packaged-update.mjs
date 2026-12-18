import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import semver from 'semver'

const product = 'Scrcpy Plus'
const repository = 'MonsterXia/scrcpy-plus'
const releases = 'https://github.com/' + repository + '/releases'

export function expectedUpdate(current, latest) {
  assert.ok(semver.valid(current) && semver.valid(latest), 'Expected a valid update version')
  return semver.gt(latest, current)
}

export async function setInstalledBeta(application, profile, beta) {
  const checked = await application.evaluate(({ BrowserWindow }, expected) => {
    const toggle = globalThis.plusUpdateAcceptance.menu().find(item => item.id === 'beta-update')
    if (!toggle) throw new Error('Beta Update menu item missing')
    if (toggle.checked !== expected) {
      // The Electron checkbox wrapper toggles checked before invoking the app's callback.
      toggle.click(toggle, BrowserWindow.getFocusedWindow(), {})
    }
    return globalThis.plusUpdateAcceptance.menu().find(item => item.id === 'beta-update')?.checked
  }, beta)
  assert.equal(checked, beta, 'Beta Update menu did not switch to the requested channel')
  const settings = JSON.parse(await readFile(path.join(profile, 'data/settings.json'), 'utf8'))
  assert.equal(settings.betaUpdate, beta, 'Beta Update channel was not persisted')
}

export async function installerFromRelease(directory, target, sourceCommit) {
  assert.ok(['win-x64', 'mac-arm64'].includes(target), 'Unsupported installer target')
  assert.match(sourceCommit, /^[0-9a-f]{40}$/, 'Invalid source commit')
  const versions = await readdir(directory, { withFileTypes: true })
  assert.equal(versions.length, 1, 'Release artifact must contain exactly one version directory')
  const [{ name: version }] = versions
  assert.ok(versions[0].isDirectory() && semver.valid(version) === version, 'Invalid release artifact version')
  const root = path.join(directory, version)
  const evidence = JSON.parse(await readFile(path.join(root, 'verification-' + target + '.json'), 'utf8'))
  const filename = [product, version, target].join('-') + (target === 'win-x64' ? '.exe' : '.dmg')
  assert.equal(evidence.installer, filename, 'Installer name does not match release artifact')
  assert.equal(evidence.sourceCommit, sourceCommit, 'Installer source commit does not match Release Build')
  assert.equal(evidence.installationAndStartup, 'passed', 'Installer did not pass release verification')
  const installer = path.join(root, filename)
  assert.ok((await lstat(installer)).isFile(), 'Installer must be a regular file')
  const hash = createHash('sha256')
  for await (const block of createReadStream(installer)) hash.update(block)
  const sha256 = hash.digest('hex')
  assert.equal(sha256, evidence.sha256, 'Installer hash does not match release evidence')
  return { installer, version, sha256, sourceCommit }
}

async function install(installer, root, upgrade) {
  const location = path.join(root, 'Installed Apps')
  const run = (file, args, env = process.env) => execFileSync(file, args, { env, stdio: 'inherit', timeout: 150_000 })
  if (process.platform === 'win32') {
    run('pwsh', ['-NoProfile', '-Command', `
      $ErrorActionPreference = "Stop"
      $mode = if ($env:PLUS_UPGRADE -eq "1") { "--updated " } else { "" }
      $installer = Start-Process -FilePath $env:PLUS_INSTALLER -ArgumentList ("/S /currentuser " + $mode + "/D=" + $env:PLUS_INSTALL_DIRECTORY) -PassThru
      if (!$installer.WaitForExit(120000)) { Stop-Process -Id $installer.Id -Force; throw "NSIS timed out" }
      if ($installer.ExitCode -ne 0) { throw "NSIS failed: $($installer.ExitCode)" }
    `], { ...process.env, PLUS_INSTALLER: installer, PLUS_UPGRADE: upgrade ? '1' : '0', PLUS_INSTALL_DIRECTORY: location })
    return path.join(location, product + '.exe')
  }

  await mkdir(location, { recursive: true })
  const volume = path.join(root, 'volume')
  await mkdir(volume, { recursive: true })
  const appName = product + '.app'
  const application = path.join(location, appName)
  const destination = upgrade ? path.join(root, appName) : application
  run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', volume, installer])
  try {
    run('ditto', [path.join(volume, appName), destination])
  } finally {
    try {
      run('hdiutil', ['detach', volume])
    } catch {
      run('hdiutil', ['detach', '-force', volume])
    }
  }
  if (upgrade) run('swift', ['-e', `
    import Foundation
    let urls = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
    _ = try FileManager.default.replaceItemAt(urls.first!, withItemAt: urls.last!)
  `, application, destination])
  return path.join(application, 'Contents/MacOS', product)
}

async function startDownloadFixture(version) {
  const next = semver.inc(version, 'major')
  const tag = 'v' + next
  const windows = process.platform === 'win32'
  const channel = windows ? 'latest.yml' : 'latest-mac.yml'
  const base = `${releases}/download/${tag}/`
  const file = `Scrcpy-Plus-${next}-${windows ? 'win-x64.exe' : 'mac-arm64.zip'}`
  const metadata = { version: next, files: [{ url: file, size: 7, sha512: Buffer.alloc(64).toString('base64') }] }
  const server = createServer(({ url }, response) => {
    if (url === '/releases') response.end(JSON.stringify([{ tag_name: tag, draft: false, prerelease: false }]))
    else if (url === '/metadata') response.end(JSON.stringify(metadata))
    else response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  return { server, origin, metadataUrl: base + channel, assetUrl: base + file, releasePage: `${releases}/tag/${tag}` }
}

export async function closeInstalledDesktop(application, executable, {
  platform = process.platform, env = process.env, run = execFileSync,
} = {}) {
  const child = application.process()
  await application.close()
  assert.equal(child.exitCode, 0, 'Installed desktop did not exit cleanly')
  // HDC can outlive Electron and lock the installation directory during NSIS upgrades.
  // Its server is shared, so only release it on disposable Windows runners.
  if (platform === 'win32' && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted') {
    const hdc = path.join(path.dirname(executable), 'resources', 'hdc', 'hdc.exe')
    run(hdc, ['kill'], { timeout: 15_000, stdio: 'inherit' })
    console.log('Released installed HDC before replacing or removing files')
  }
}

export async function probe(executable, version, profile, expectations, report, output, stage, expectedBeta,
  checkCandidateDownload = true) {
  console.log(stage, 'start desktop', version)
  const application = await electron.launch({
    executablePath: executable,
    env: { ...process.env, SCRCPY_PLUS_PROFILE: profile },
    chromiumSandbox: true,
    timeout: 30_000,
  })
  try {
    await application.firstWindow({ timeout: 30_000 })
    let updateWindows = 0
    application.on('window', () => { updateWindows++ })
    const runtime = await application.evaluate(({ app, Menu, session, shell }) => {
      const network = session.fromPartition('electron-updater', { cache: false })
      const state = globalThis.plusUpdateAcceptance = {
        mode: 'online', pending: [], requested: [], completed: [], handoffs: [], blocked: 0,
        reset: mode => {
          state.mode = mode
          state.requested.length = 0
          state.completed.length = 0
          state.handoffs.length = 0
          state.blocked = 0
        },
        menu: () => {
          const all = menu => menu.items.flatMap(item => [item, ...(item.submenu ? all(item.submenu) : [])])
          return all(Menu.getApplicationMenu())
        },
      }
      network.webRequest.onBeforeRequest((details, callback) => {
        const url = new URL(details.url)
        state.requested.push(url.origin + url.pathname)
        if (state.mode === 'download') {
          const fixture = state.downloadFixture
          const request = url.origin + url.pathname
          if (request === 'https://api.github.com/repos/MonsterXia/scrcpy-plus/releases') {
            return callback({ redirectURL: fixture.origin + '/releases' })
          }
          if (request === fixture.metadataUrl) return callback({ redirectURL: fixture.origin + '/metadata' })
          if (request === fixture.assetUrl) {
            state.blocked++
            state.pending.push(callback)
            return
          }
          return callback({ cancel: url.origin !== fixture.origin })
        }
        if (state.mode === 'hold') state.pending.push(callback)
        else {
          const cancel = state.mode === 'offline'
          if (cancel) state.blocked++
          callback({ cancel })
        }
      })
      network.webRequest.onCompleted(details => {
        const url = new URL(details.url)
        state.completed.push({ path: url.origin + url.pathname, status: details.statusCode })
      })
      // Verify the actual release-page IPC action without launching a second app.
      shell.openExternal = async url => { state.handoffs.push(url) }
      return {
        packaged: app.isPackaged, version: app.getVersion(), arch: process.arch, profile: app.getPath('userData'),
        beta: state.menu().find(item => item.id === 'beta-update')?.checked,
      }
    })
    assert.equal(runtime.packaged, true)
    assert.equal(runtime.version, version)
    assert.equal(runtime.arch, process.arch)
    assert.equal(await realpath(runtime.profile), profile)
    assert.equal(runtime.beta, expectedBeta, 'Beta Update setting was not loaded from the shared profile')
    report[stage] = { runtime, scenarios: [] }

    async function open(beta, mode) {
      console.log(stage, 'checking', mode, beta ? 'beta' : 'stable')
      await setInstalledBeta(application, profile, beta)
      const window = application.waitForEvent('window', { timeout: 15_000 })
      const invokeMenu = application.evaluate(({ BrowserWindow }, mode) => {
        const state = globalThis.plusUpdateAcceptance
        state.reset(mode)
        const menu = state.menu().find(item => /^Check for Updates/i.test(item.label))
        if (!menu?.enabled) throw new Error('Check for Updates menu item unavailable')
        // The async click handler settles when its result window closes.
        void menu.click(menu, BrowserWindow.getFocusedWindow(), {})
      }, mode)
      const [page] = await Promise.all([window, invokeMenu])
      return page
    }

    async function check(name, beta, latest, offline = false) {
      const page = await open(beta, offline ? 'offline' : 'online')
      await page.waitForSelector('#update-heading', { timeout: 10_000 })
      const available = !offline && expectedUpdate(version, latest)
      const title = offline ? 'Couldn’t check for updates' : available ? 'Update available' : 'You’re up to date'
      await page.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 45_000 })
      if (!offline) {
        const actual = await page.evaluate(() => window.main.getUpdateState())
        assert.equal(actual.latestVersion, latest, 'Unexpected release metadata version')
      }
      await page.screenshot({ path: path.join(output, stage + '-' + name + '.png') })
      const closed = page.waitForEvent('close', { timeout: 10_000 })
      await Promise.all([closed, page.getByRole('button', { name: available ? 'Open release page' : 'OK', exact: true }).click()])
      const network = await application.evaluate(() => {
        const { requested, completed, handoffs, blocked } = globalThis.plusUpdateAcceptance
        return { requested, completed, handoffs, blocked }
      })
      if (offline) assert.ok(network.blocked > 0, 'The offline check did not block an updater request')
      else {
        const metadata = process.platform === 'win32' ? 'latest.yml' : 'latest-mac.yml'
        // GitHub may serve the metadata directly or redirect it to a CDN URL.
        assert.ok(network.requested.includes(releases + '/download/v' + latest + '/' + metadata),
          'Incorrect platform metadata request')
      }
      assert.deepEqual(network.handoffs, available ? [releases + '/tag/v' + latest] : [])
      report[stage].scenarios.push({ name, title, available, ...network })
    }

    await check('stable', false, expectations.stable)
    await check('beta', true, expectations.beta)
    await check('offline', true, expectations.beta, true)
    const cancelled = await open(true, 'hold')
    try {
      await cancelled.getByRole('progressbar').waitFor({ timeout: 10_000 })
      for (let tries = 0; tries < 200; tries++) {
        if (await application.evaluate(() => globalThis.plusUpdateAcceptance.pending.length > 0)) break
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      assert.ok(await application.evaluate(() => globalThis.plusUpdateAcceptance.pending.length > 0), 'No update request was held')
      await Promise.all([
        cancelled.waitForEvent('close', { timeout: 10_000 }),
        cancelled.getByRole('button', { name: 'Cancel', exact: true }).click(),
      ])
    } finally {
      await application.evaluate(() => {
        const state = globalThis.plusUpdateAcceptance
        state.mode = 'online'
        for (const callback of state.pending.splice(0)) callback({ cancel: true })
      })
    }
    report[stage].scenarios.push({ name: 'cancelled' })
    // Successful retry must open a new window after the held request was released.
    await check('recovered', true, expectations.beta)
    assert.equal(updateWindows, 5, 'An unexpected update window opened during the check')

    if (stage === 'candidate' && checkCandidateDownload) {
      const { server, ...fixture } = await startDownloadFixture(version)
      try {
        await application.evaluate((_electron, value) => { globalThis.plusUpdateAcceptance.downloadFixture = value }, fixture)
        const page = await open(true, 'download')
        const download = page.getByRole('button', { name: 'Download update', exact: true })
        const retry = page.getByRole('button', { name: 'Retry download', exact: true })
        try {
          await download.waitFor({ timeout: 15_000 })
        } catch (error) {
          const state = await page.evaluate(() => window.main.getUpdateState()).catch(() => undefined)
          const network = await application.evaluate(() => {
            const { requested, completed } = globalThis.plusUpdateAcceptance
            return { requested, completed }
          })
          throw new Error(`Expected an in-app update from the fixture: ${JSON.stringify({ state, network })}`, { cause: error })
        }
        assert.equal(await application.evaluate(() => globalThis.plusUpdateAcceptance.blocked), 0,
          'Checking should not fetch the installer')
        for (const [button, attempt] of [[download, 1], [retry, 2]]) {
          await button.click()
          await page.getByRole('progressbar').waitFor({ timeout: 15_000 })
          const requests = await application.evaluate(async () => {
            const state = globalThis.plusUpdateAcceptance
            for (let tries = 0; !state.pending.length && tries < 200; tries++) {
              await new Promise(resolve => setTimeout(resolve, 50))
            }
            const pending = state.pending.shift()
            if (!pending) throw new Error('No installer request was held')
            pending({ cancel: true })
            return state.blocked
          })
          assert.equal(requests, attempt)
          await retry.waitFor({ timeout: 15_000 })
        }
        await Promise.all([
          page.waitForEvent('close', { timeout: 10_000 }),
          page.getByRole('button', { name: 'Open release page', exact: true }).click(),
        ])
        const handoffs = await application.evaluate(() => globalThis.plusUpdateAcceptance.handoffs)
        assert.deepEqual(handoffs, [fixture.releasePage])
        assert.equal(updateWindows, 6)
        report[stage].scenarios.push({ name: 'download-failed-and-retried', blocked: 2, handoffs })
      } finally {
        await application.evaluate(() => {
          for (const callback of globalThis.plusUpdateAcceptance.pending.splice(0)) callback({ cancel: true })
        }).catch(() => {})
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
      }
    } else if (stage === 'candidate') {
      report[stage].scenarios.push({ name: 'download-failed-and-retried', skipped: 'historical candidate explicitly selected' })
    }
  } finally {
    console.log(stage, 'closing')
    await closeInstalledDesktop(application, executable)
  }
}

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted',
    'Installation requires a disposable GitHub-hosted runner')
  assert.equal(process.arch, process.env.EXPECTED_ARCH)
  const [target, baselineSha, candidateSha, stable, beta] = process.argv.slice(2)
  assert.equal(target, process.platform === 'win32' && process.arch === 'x64' ? 'win-x64'
    : process.platform === 'darwin' && process.arch === 'arm64' ? 'mac-arm64' : undefined)
  assert.ok(semver.valid(stable) === stable && !semver.prerelease(stable) && semver.valid(beta) === beta &&
    semver.gte(beta, stable), 'Expected canonical stable and Beta-channel versions')

  const output = path.resolve('release/plus-update-acceptance')
  await mkdir(output, { recursive: true })
  const root = await mkdtemp(path.join(await realpath(process.env.RUNNER_TEMP), 'plus-update-'))
  const profile = path.join(root, 'profile')
  const settings = path.join(profile, 'data/settings.json')
  const report = { target, stable, beta, passed: false }
  try {
    const input = path.resolve('release/plus-update-input')
    const baseline = await installerFromRelease(path.join(input, 'baseline'), target, baselineSha)
    const candidate = await installerFromRelease(path.join(input, 'candidate'), target, candidateSha)
    assert.ok(expectedUpdate(baseline.version, candidate.version), 'Candidate must be newer than the baseline')
    report.installers = [baseline, candidate].map(({ installer, ...entry }) => ({ file: path.basename(installer), ...entry }))
    await mkdir(path.dirname(settings), { recursive: true })
    await writeFile(settings, JSON.stringify({ language: 'en-US', theme: 'dark', betaUpdate: false }))
    console.log('Install baseline')
    const baselineExe = await install(baseline.installer, root, false)
    await probe(baselineExe, baseline.version, profile, { stable, beta }, report, output, 'baseline', false)
    console.log('Upgrade in place')
    const candidateExe = await install(candidate.installer, root, true)
    assert.equal(candidateExe, baselineExe)
    const preserved = JSON.parse(await readFile(settings, 'utf8'))
    assert.ok(preserved.language === 'en-US' && preserved.theme === 'dark' && preserved.betaUpdate === true,
      'In-place installation changed the seeded profile')
    await probe(candidateExe, candidate.version, profile, { stable, beta }, report, output, 'candidate', true,
      process.env.CANDIDATE_CHECK_ONLY !== 'true')
    report.passed = true
    console.log('All upgrade and update checks passed')
  } catch (error) {
    report.error = String(error)
    throw error
  } finally {
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
