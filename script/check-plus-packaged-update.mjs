import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import semver from 'semver'
import { desktopProbeOptions } from './lib/desktop-probe-profile.cjs'
import { checkInstalledAutomation, checkReleaseClient, checkStandaloneClient } from './lib/installed-automation.mjs'
import { preflightInstallers, preflightOptions, preflightSummary, preparePreflight } from './lib/upgrade-preflight.mjs'

const product = 'Scrcpy Plus'
const repository = 'MonsterXia/scrcpy-plus'
const releases = 'https://github.com/' + repository + '/releases'

const preferences = { language: 'en-US', theme: 'dark' }
const screencast = { scale: 0.5, alwaysOnTop: true }
// 1.0.5 supports the screencast settings. The newer device alias is synthetic
// and exercises round-tripping an additional preference through the old store.
const deviceProfiles = [{ id: 'android/android:fixture', alias: 'Fixture', favorite: true }]

export async function seedProfile(profile) {
  const data = path.join(profile, 'data')
  await mkdir(data, { recursive: true })
  for (const [name, value] of Object.entries({
    settings: { ...preferences, betaUpdate: false }, screencast, main: { deviceProfiles },
  })) {
    await writeFile(path.join(data, name + '.json'), JSON.stringify(value), { flag: 'wx' })
  }
}

export async function checkProfile(profile, betaUpdate, page) {
  const read = async name => JSON.parse(await readFile(path.join(profile, 'data', name + '.json'), 'utf8'))
  const settings = await read('settings')
  const expected = { ...preferences, betaUpdate }
  for (const [name, value] of Object.entries(expected)) assert.equal(settings[name], value, 'Changed setting: ' + name)
  assert.deepEqual((await read('main')).deviceProfiles, deviceProfiles, 'Changed device preferences')
  // The screencast IPC is registered only when opening a device window.
  const saved = await read('screencast')
  for (const [name, value] of Object.entries(screencast)) assert.equal(saved[name], value, 'Changed screencast setting: ' + name)
  if (page) {
    await page.waitForFunction(() => !!window.main?.getSettingsStore && !!window.main.getMainStore,
      undefined, { timeout: 15_000 })
    const loaded = await page.evaluate(async () => ({
      language: await window.main.getSettingsStore('language'),
      theme: await window.main.getSettingsStore('theme'),
      betaUpdate: await window.main.getSettingsStore('betaUpdate'),
      deviceProfiles: await window.main.getMainStore('deviceProfiles'),
    }))
    assert.deepEqual(loaded, { ...expected, deviceProfiles }, 'Installed app did not reload the seeded profile')
  }
  return { ...expected, screencastOnDisk: screencast, syntheticDeviceProfiles: deviceProfiles.length }
}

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
  if (Object.hasOwn(evidence, 'version')) assert.equal(evidence.version, version, 'Unexpected installer version')
  if (Object.hasOwn(evidence, 'architecture')) assert.equal(evidence.architecture, target.split('-')[1])
  const installer = path.join(root, filename)
  assert.ok((await lstat(installer)).isFile(), 'Installer must be a regular file')
  const hash = createHash('sha256')
  for await (const block of createReadStream(installer)) hash.update(block)
  const sha256 = hash.digest('hex')
  assert.equal(sha256, evidence.sha256, 'Installer hash does not match release evidence')
  return { installer, version, sha256, sourceCommit, releaseSignature: releaseSignature(evidence, target) }
}

// Only project the status from the matching Release Build receipt. This run
// verifies the installer digest. Signature checks belong to the release job.
export function releaseSignature(evidence, target) {
  if (target === 'mac-arm64') {
    const { developerIdSignature = 'not-recorded' } = evidence
    assert.ok(['passed', 'not-recorded'].includes(developerIdSignature), 'Invalid Developer ID evidence')
    return { developerIdSignature }
  }
  const { authenticodeStatus = 'not-recorded', signing } = evidence
  assert.ok(['Valid', 'NotSigned', 'not-recorded'].includes(authenticodeStatus), 'Invalid Authenticode evidence')
  // Earlier Windows reports, including 1.0.5, had no signing policy.
  if (signing === undefined) return { authenticodeStatus }
  assert.ok(['required', 'unsigned'].includes(signing), 'Invalid signing policy')
  for (const item of [evidence, evidence.application, evidence.uninstaller]) {
    assert.equal(item?.authenticodeStatus, signing === 'required' ? 'Valid' : 'NotSigned', 'Inconsistent signing status')
    assert.equal(item.timestamped, signing === 'required', 'Inconsistent timestamp status')
  }
  return { signing, authenticodeStatus, timestamped: evidence.timestamped }
}

async function install(installer, root, upgrade) {
  const location = path.join(root, 'Installed Apps')
  const run = (file, args, env = process.env) => execFileSync(file, args, { env, stdio: 'inherit', timeout: 150_000 })
  if (process.platform === 'win32') {
    run('pwsh', ['-NoProfile', '-Command', `
      $ErrorActionPreference = "Stop"
      $mode = if ($env:PLUS_UPGRADE -eq "1") { "--updated " } else { "" }
      $installer = Start-Process -FilePath $env:PLUS_INSTALLER -ArgumentList ("/S /currentuser " + $mode + "/D=" + $env:PLUS_INSTALL_DIRECTORY) -WindowStyle Hidden -PassThru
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
  // macOS can remove the app bundle even while HDC is still running.
  // The server is shared, so only release it on disposable hosted runners.
  if (['win32', 'darwin'].includes(platform) && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted') {
    const hdc = path.join(path.dirname(executable), platform === 'win32' ? 'resources/hdc/hdc.exe' : '../Resources/hdc/hdc')
    run(hdc, ['kill'], { timeout: 15_000, stdio: 'inherit' })
    console.log('Released installed HDC before replacing or removing files')
  }
}

// The update action destroys its window. On macOS Playwright can lose the
// target between dispatching a real click and receiving its acknowledgement.
export async function clickClosingButton(page, name) {
  const button = page.getByRole('button', { name, exact: true })
  let trustedClicks = 0
  let crashed = false
  page.once('crash', () => { crashed = true })
  // Report at capture time. An exposed Playwright binding can lose its
  // asynchronous reply when Electron destroys the renderer in the same turn.
  const token = randomUUID()
  page.on('console', message => { if (message.text() === token) trustedClicks++ })
  await button.evaluate((element, token) => {
    window.addEventListener('click', event => {
      if (event.isTrusted && event.composedPath().includes(element)) console.debug(token)
    }, { capture: true })
  }, token)
  await Promise.all([
    page.waitForEvent('close', { timeout: 10_000 }),
    button.click().catch(error => {
      if (!/^locator\.click: Target page, context or browser has been closed(?:\r?\n|$)/.test(error.message)) throw error
    }),
  ])
  assert.ok(!crashed, 'Update window crashed')
  assert.equal(trustedClicks, 1, 'Expected one trusted click on ' + name)
}

export async function probe(executable, version, profile, expectations, report, output, stage, expectedBeta,
  checkCandidateDownload = true) {
  console.log(stage, 'start desktop', version)
  report[stage] = { closed: false, scenarios: [] }
  const application = await electron.launch(desktopProbeOptions(profile, {
    executablePath: executable,
    chromiumSandbox: true,
    timeout: 30_000,
  }))
  try {
    const desktop = await application.firstWindow({ timeout: 30_000 })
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
        packaged: app.isPackaged, version: app.getVersion(), arch: process.arch, pid: process.pid, profile: app.getPath('userData'),
        executable: app.getPath('exe'), appPath: app.getAppPath(),
        beta: state.menu().find(item => item.id === 'beta-update')?.checked,
      }
    })
    assert.equal(runtime.packaged, true)
    assert.equal(runtime.version, version)
    assert.equal(runtime.arch, process.arch)
    const resources = path.resolve(path.dirname(executable), process.platform === 'win32' ? 'resources' : '../Resources')
    for (const [actual, expected] of [
      [runtime.profile, profile], [runtime.executable, executable], [runtime.appPath, path.join(resources, 'app.asar')],
    ]) {
      assert.equal(path.relative(expected, await realpath(actual)), '', 'Unexpected installed application or profile path')
    }
    assert.equal(runtime.beta, expectedBeta, 'Beta Update setting was not loaded from the shared profile')
    const persisted = await checkProfile(profile, expectedBeta, desktop)
    report[stage].runtime = {
      packaged: runtime.packaged, version: runtime.version, arch: runtime.arch, beta: runtime.beta,
      installedPathsVerified: true, persisted,
    }
    if (stage === 'restart') return
    if (stage === 'candidate' && semver.gt(version, '1.0.5')) {
      report[stage].automation = await checkInstalledAutomation(desktop, runtime, profile, process.env)
      // The packaging job still has the standalone client from this exact build.
      if (report.preflight) {
        const client = checkStandaloneClient(runtime, profile)
        assert.equal(client.cliSha256, process.env.CLIENT_SHA256, 'Client changed since the fresh install')
        Object.assign(report[stage].automation, client)
      } else {
        const directory = path.resolve('release/plus-update-input', report.target === 'win-x64' ? 'client' : 'candidate')
        const client = await checkReleaseClient(runtime, profile, directory, report.installers[1].sourceCommit, process.env.CANDIDATE_RUN)
        Object.assign(report[stage].automation, client)
      }
    }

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
      await clickClosingButton(page, available ? 'Open release page' : 'OK')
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
      await clickClosingButton(cancelled, 'Cancel')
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
        await clickClosingButton(page, 'Open release page')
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
    report[stage].closed = true
  }
}

function requireHostedRunner(env) {
  assert.ok(env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted',
    'Installation requires a disposable GitHub-hosted runner')
}

async function assertRemoved(file) {
  await assert.rejects(lstat(file), { code: 'ENOENT' }, 'Removal left ' + path.basename(file))
}

export async function cleanInstallation(root, report, {
  platform = process.platform, env = process.env, run = execFileSync,
} = {}) {
  requireHostedRunner(env)
  const temporary = await realpath(env.RUNNER_TEMP)
  assert.equal(path.dirname(root), temporary, 'Unexpected temporary root')
  assert.match(path.basename(root), /^plus-update-[a-zA-Z0-9]{6}$/)
  assert.equal(await realpath(root), root, 'Unexpected redirected root')
  // A failed launch or replacement may leave a process using the app,
  // or a DMG mounted. Let the disposable runner reclaim it in that case.
  assert.notEqual(report.installation, 'in-progress', 'Installation did not finish')
  for (const stage of ['baseline', 'candidate', 'restart']) {
    if (report[stage]) assert.equal(report[stage].closed, true, 'Unconfirmed desktop exit: ' + stage)
  }
  const location = path.join(root, 'Installed Apps')
  if (report.installation === 'installed') {
    report.cleanup.uninstall = 'failed'
    if (platform === 'win32') {
      const uninstaller = path.join(location, 'Uninstall ' + product + '.exe')
      assert.ok((await lstat(uninstaller)).isFile() && await realpath(uninstaller) === uninstaller,
        'Unexpected NSIS uninstaller')
      run('pwsh', ['-NoProfile', '-Command', `
        $ErrorActionPreference = "Stop"
        $process = Start-Process -FilePath $env:PLUS_UNINSTALLER -ArgumentList "/S /currentuser" -WindowStyle Hidden -PassThru -Wait
        if ($process.ExitCode -ne 0) { throw "NSIS uninstall failed: $($process.ExitCode)" }
      `], { env: { ...env, PLUS_UNINSTALLER: uninstaller }, stdio: 'inherit', timeout: 150_000 })
      await assertRemoved(uninstaller)
      await assertRemoved(path.join(location, product + '.exe'))
      await assertRemoved(path.join(location, 'resources', 'app.asar'))
      // Check the entire NSIS installation before removing the enclosing scratch directory.
      await assertRemoved(location)
      report.cleanup.uninstall = 'NSIS currentuser'
    } else {
      assert.equal(platform, 'darwin')
      const bundle = path.join(location, product + '.app')
      assert.ok((await lstat(bundle)).isDirectory() && await realpath(bundle) === bundle, 'Unexpected app bundle')
      await rm(bundle, { recursive: true })
      await assertRemoved(bundle)
      report.cleanup.uninstall = 'DMG copy removed'
    }
  }
  await rm(root, { recursive: true, maxRetries: 5 })
  await assertRemoved(root)
  report.cleanup.scratchRemoved = true
}

async function main() {
  requireHostedRunner(process.env)
  const target = process.platform === 'win32' && process.arch === 'x64' ? 'win-x64'
    : process.platform === 'darwin' && process.arch === 'arm64' ? 'mac-arm64' : undefined
  assert.ok(target, 'Unsupported upgrade platform')
  const [mode, baselineSha, candidateSha, stableInput, betaInput] = process.argv.slice(2)
  const preflight = mode === '--prepare-preflight' || mode === '--ci-preflight'
  const { stable, beta } = preflight ? preflightOptions(process.env, target) : { stable: stableInput, beta: betaInput }
  if (preflight) {
    assert.equal(process.argv.length, 3)
    assert.equal(await realpath(process.cwd()), await realpath(process.env.GITHUB_WORKSPACE))
    if (mode === '--prepare-preflight') {
      console.log('Non-publishing CI build version:', await preparePreflight(process.cwd()))
      return
    }
  } else {
    assert.equal(process.arch, process.env.EXPECTED_ARCH)
    assert.equal(mode, target)
  }
  assert.ok(semver.valid(stable) === stable && !semver.prerelease(stable) && semver.valid(beta) === beta &&
    semver.gte(beta, stable), 'Expected canonical stable and Beta-channel versions')

  const output = path.resolve(preflight ? 'release/upgrade-preflight' : 'release/plus-update-acceptance')
  await mkdir(output, { recursive: true })
  const root = await mkdtemp(path.join(await realpath(process.env.RUNNER_TEMP), 'plus-update-'))
  const profile = path.join(root, 'profile')
  const report = {
    target, stable, beta, preflight, passed: false, installation: 'not-started',
    cleanup: { uninstall: 'not-attempted', scratchRemoved: false },
  }
  async function installVersion(installer, upgrade) {
    report.installation = 'in-progress'
    const executable = await install(installer, root, upgrade)
    report.installation = 'installed'
    return executable
  }
  let failure
  try {
    const input = path.resolve('release/plus-update-input')
    const [baseline, candidate] = preflight ? await preflightInstallers(root, target) : [
      await installerFromRelease(path.join(input, 'baseline'), target, baselineSha),
      await installerFromRelease(path.join(input, 'candidate'), target, candidateSha),
    ]
    assert.ok(expectedUpdate(baseline.version, candidate.version), 'Candidate must be newer than the baseline')
    report.installers = [baseline, candidate].map(({ installer, ...entry }) => ({ file: path.basename(installer), ...entry }))
    await seedProfile(profile)
    console.log('Install baseline')
    const baselineExe = await installVersion(baseline.installer, false)
    await probe(baselineExe, baseline.version, profile, { stable, beta }, report, output, 'baseline', false)
    await checkProfile(profile, true)
    console.log('Upgrade in place')
    const candidateExe = await installVersion(candidate.installer, true)
    assert.equal(candidateExe, baselineExe)
    await checkProfile(profile, true)
    await probe(candidateExe, candidate.version, profile, { stable, beta }, report, output, 'candidate', true,
      preflight || process.env.CANDIDATE_CHECK_ONLY !== 'true')
    await checkProfile(profile, true)
    await probe(candidateExe, candidate.version, profile, { stable, beta }, report, output, 'restart', true)
    await checkProfile(profile, true)
  } catch (error) {
    failure = error
    report.failure = 'verification'
  }
  try {
    await cleanInstallation(root, report)
    report.passed = !report.failure
  } catch (error) {
    report.failure = failure ? 'verification and cleanup' : 'cleanup'
    if (failure) throw new AggregateError([failure, error], 'Upgrade verification and cleanup failed')
    throw error
  } finally {
    if (preflight) console.log('Non-publishing upgrade preflight:', JSON.stringify(preflightSummary(report)))
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
  if (report.failure) throw failure
  console.log('All upgrade, restart, update and cleanup checks passed')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
