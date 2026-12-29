import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { desktopProbeOptions } from './lib/desktop-probe-profile.cjs'
import { runtimeMaterials } from './lib/electron-runtime-notices.mjs'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { verifyRendererArchive, verifyWindowsChineseFont } from './lib/ui-asset-check.mjs'
import { waitForWindowVisible } from './lib/smoke-window.mjs'
import { checkInstalledAutomation, checkStandaloneClient } from './lib/installed-automation.mjs'
import { assertFileDigest, cliArchivePath } from './lib/cli-archive.mjs'

assert.ok(['win32', 'darwin'].includes(process.platform), 'Unsupported smoke check platform')
assert.ok(process.argv[2], 'Pass the installed application executable path')
const isWindows = process.platform === 'win32'
const hosted = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
const evidenceDir = process.env.SCRCPY_PLUS_FONT_EVIDENCE
const scale = Number(process.argv[3])
if (evidenceDir && isWindows) assert.ok([1, 1.25, 1.5].includes(scale))
const executablePath = await realpath(process.argv[2])
const installDir = path.dirname(executablePath)
const resourcesDir = path.resolve(installDir, isWindows ? 'resources' : '../Resources')
const hdcResource = isWindows ? 'hdc/hdc.exe' : 'hdc/hdc'
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
const temporaryRoot = await realpath(os.tmpdir())
const profile = await mkdtemp(path.join(temporaryRoot, 'scrcpy-harmony-startup-'))
let application
let child
let runtime
let output = ''

function killApp() {
  if (child && child.exitCode === null && child.signalCode === null) {
    if (isWindows) {
      execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 10_000,
      })
    } else {
      // Playwright launches Unix applications in their own process group.
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
  }
}

async function assertSamePath(actual, expected) {
  const paths = await Promise.all([realpath(actual), realpath(expected)])
  assert.equal(...paths.map((p) => isWindows ? p.toLowerCase() : p))
}

// Bound IPC calls and shutdown as well as Playwright's individual operations.
const deadline = setTimeout(() => {
  console.error('Installed application smoke check timed out\n' + output)
  try {
    killApp()
  } finally {
    process.exit(1)
  }
}, 90_000)

try {
  const runtimeEnvironment = { ...process.env }
  if (isWindows) {
    const key = Object.keys(runtimeEnvironment).find(key => key.toLowerCase() === 'path') || 'PATH'
    const mingw = (process.env.MINGW_PREFIX || '').replaceAll('\\', '/').toLowerCase()
    // The installed app must load without the CI machine's Node/MinGW DLLs.
    runtimeEnvironment[key] = (runtimeEnvironment[key] || '').split(path.delimiter).filter(directory => {
      const normalized = directory.replaceAll('\\', '/').toLowerCase()
      return !(mingw && (normalized === mingw || normalized.startsWith(mingw + '/'))) && !existsSync(path.join(directory, 'node.exe'))
    }).join(path.delimiter)
  }
  application = await electron.launch(desktopProbeOptions(profile, {
    env: runtimeEnvironment,
    executablePath,
    cwd: installDir,
    args: ['--enable-logging',
      ...(evidenceDir && isWindows ? ['--force-device-scale-factor=' + scale] : [])],
    chromiumSandbox: true,
    timeout: 30_000,
  }))
  child = application.process()
  const appendOutput = (chunk) => {
    output = (output + chunk.toString()).slice(-32_000)
  }
  child.stdout?.on('data', appendOutput)
  child.stderr?.on('data', appendOutput)
  const page = await application.firstWindow({ timeout: 30_000 })
  page.setDefaultTimeout(20_000)
  const failures = []
  page.on('crash', () => failures.push('Renderer crashed'))
  page.on('pageerror', (error) => failures.push(error.message))

  runtime = await application.evaluate(({ app }) => ({
    packaged: app.isPackaged,
    appPath: app.getAppPath(),
    executable: app.getPath('exe'),
    electron: process.versions.electron,
    pid: process.pid,
    arch: process.arch,
    version: app.getVersion(),
    userData: app.getPath('userData'),
  }))
  assert.equal(runtime.packaged, true)
  await assertSamePath(runtime.executable, executablePath)
  await assertSamePath(runtime.appPath, path.join(resourcesDir, 'app.asar'))
  await assertSamePath(runtime.userData, profile)
  assert.equal(runtime.version, pkg.version)
  assert.equal(runtime.electron, pkg.devDependencies.electron)
  assert.equal(runtime.arch, process.arch)

  const packagedMetadata = await application.evaluate(({ app }) => {
    const fs = process.getBuiltinModule('fs')
    const path = process.getBuiltinModule('path')
    const crypto = process.getBuiltinModule('crypto')
    const root = app.getAppPath()
    const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')
    const { author, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    return {
      author, license, licenseDigest: digest('LICENSE'),
      notices: digest('THIRD_PARTY_NOTICES.txt'),
    }
  })
  assert.equal(packagedMetadata.author, pkg.author)
  assert.equal(packagedMetadata.license, 'MIT')
  assert.equal(packagedMetadata.licenseDigest, createHash('sha256').update(await readFile(new URL('../LICENSES/MIT.txt', import.meta.url))).digest('hex'))
  const sourceRoot = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
  // The install checks independently audit coverage against the Vite inputs.
  const expectedNotices = await readFile(path.join(sourceRoot, 'dist/THIRD_PARTY_NOTICES.txt'))
  assert.equal(packagedMetadata.notices, createHash('sha256').update(expectedNotices).digest('hex'))

  const noticeDir = isWindows ? installDir : resourcesDir
  const electronLicense = await readFile(path.join(sourceRoot, 'node_modules/electron/LICENSE'))
  assert.ok((await readFile(path.join(noticeDir, 'LICENSE.electron.txt'))).equals(electronLicense), 'Electron LICENSE changed')
  const credits = await readFile(path.join(noticeDir, 'LICENSES.chromium.html'))
  for (const title of ['ffmpeg', 'SwiftShader', 'DirectX-Shader-Compiler', 'Vulkan Loader Components']) {
    assert.ok(credits.includes(`<span class="title">${title}</span>`), `Missing Chromium notice: ${title}`)
  }
  // Compare the full platform-specific credits for the two release targets.
  const creditsSha256 = {
    'win32-x64': '7dac8267ac6da8d959cfe88f5f055b18a397f10230380b5329125e167bf5639b',
    'darwin-arm64': '214152f78cc0b611f63ff8faefcc6670c4605ffbff05f092bb671e6df80ce741',
  }[`${process.platform}-${runtime.arch}`]
  if (creditsSha256) assert.equal(createHash('sha256').update(credits).digest('hex'), creditsSha256)

  for (const file of runtimeMaterials) {
    const installed = await readFile(path.join(resourcesDir, 'electron-runtime', file))
    const source = await readFile(path.join(sourceRoot, 'vendor/electron-runtime', file))
    assert.ok(installed.equals(source), `Installed Electron source material mismatch: ${file}`)
  }

  await verifyRendererArchive(runtime.appPath)

  const expectedPage = pathToFileURL(
    path.join(resourcesDir, 'app.asar/renderer/index.html')
  )
  await page.waitForURL(expectedPage.href)
  assert.equal(await page.title(), pkg.productName)
  // The unified mirroring page is the default entry for a clean profile.
  await page.locator('#app [data-panel="devices"] [data-mirror-workspace]').waitFor({ state: 'visible' })
  const bridge = await page.evaluate(async (hdcResource) => ({
    targets: await window.main.getHarmonyTargets(),
    devices: await window.main.getDevices(),
    sessions: await window.main.getMirrorSessions(),
    layout: await window.main.getMirrorLayout(),
    overviewBridge: typeof window.main.getDeviceOverview,
    focusBridge: typeof window.main.focusMirror,
    customTitlebar: await window.main.isCustomTitlebar(),
    hdcPath: await window.main.resolveResources(hdcResource),
  }), hdcResource)
  assert.ok(
    Array.isArray(bridge.targets),
    'Device enumeration IPC did not return an array'
  )
  assert.ok(Array.isArray(bridge.devices.targets), 'Unified device discovery IPC failed')
  assert.ok(Array.isArray(bridge.sessions), 'Mirror session IPC failed')
  assert.ok(['independent', 'side-by-side', 'merged'].includes(bridge.layout))
  assert.equal(bridge.overviewBridge, 'function')
  assert.equal(bridge.focusBridge, 'function')
  assert.equal(await page.locator('aside #workspace-device').count(), 0)
  assert.equal(bridge.customTitlebar, true)
  await assertSamePath(bridge.hdcPath, path.join(resourcesDir, hdcResource))
  const nativeBackends = await application.evaluate(() => {
    const path = process.getBuiltinModule('path'), fs = process.getBuiltinModule('fs')
    const crypto = process.getBuiltinModule('crypto')
    const root = process.resourcesPath
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'platform-backends.json'), 'utf8'))
    const bytes = fs.readFileSync(path.join(root, 'android/scrcpy-server'))
    return { manifest, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      airplay: fs.existsSync(path.join(root, 'airplay')) }
  })
  assert.deepEqual(Object.keys(nativeBackends.manifest), ['android'])
  assert.equal(nativeBackends.airplay, false)
  assert.equal(nativeBackends.size, nativeBackends.manifest.android.size)
  assert.equal(nativeBackends.sha256, nativeBackends.manifest.android.sha256)
  const browserWindow = await application.browserWindow(page)
  // DOM readiness can precede ready-to-show (or the application's fallback).
  // Observe the actual window without forcing it to show or skipping the check.
  await waitForWindowVisible(browserWindow)

  if (hosted) {
    runtime.automation = await checkInstalledAutomation(page, runtime, profile, runtimeEnvironment)
    Object.assign(runtime.automation, checkStandaloneClient(runtime, profile))
    if (!isWindows) await assertFileDigest(cliArchivePath(runtime.version), runtime.automation.cliSha256)
  } else {
    // The standalone smoke entry also accepts an unpacked local build without a release directory.
    await page.locator('#app [data-action="settings"]').click()
  }
  const settingsPage = page.locator('#app [data-panel="settings"] [data-settings]')
  await settingsPage.waitFor({ state: 'visible' })
  await settingsPage.getByRole('heading', { name: 'HDC', exact: true })
    .waitFor({ state: 'visible' })
  if (isWindows) {
    if (evidenceDir) {
      await browserWindow.evaluate(win => win.setContentSize(1200, 720))
      await page.waitForFunction(() => innerWidth >= 1100)
    }
    // The connection test scrolls to the MCP card. Restore the original font probe viewport.
    await settingsPage.locator('h1').scrollIntoViewIfNeeded()
    await verifyWindowsChineseFont(page, scale, evidenceDir)
  }
  // Retained errors cover early page failures before the listener was attached.
  failures.push(...(await page.pageErrors()).map((error) => error.message))
  failures.push(...(await page.consoleMessages())
    .filter((message) => message.type() === 'error').map((message) => message.text()))
  assert.deepEqual(failures, [], 'Startup or settings page reported errors')
  assert.equal(child.exitCode, null, 'Application exited during the smoke check')
  await application.close()
  assert.equal(child.exitCode, 0, 'Application did not exit cleanly')
} catch (error) {
  console.error(output)
  throw error
} finally {
  try {
    if (child && child.exitCode === null && child.signalCode === null) {
      await application.close()
    }
  } finally {
    try {
      killApp()
      // Only remove the unique profile created by this run, directly under TEMP.
      assert.equal(path.dirname(profile), temporaryRoot)
      await rm(profile, {
        recursive: true, force: true, maxRetries: 5, retryDelay: 100,
      })
      assert.ok(!existsSync(profile), 'Temporary desktop profile was not removed')
    } finally {
      clearTimeout(deadline)
    }
  }
}
const artifact = {}
if (hosted) {
  const suffix = isWindows ? 'win-x64.exe' : 'mac-arm64.dmg'
  artifact.installer = [pkg.productName, pkg.version, suffix].join('-')
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path.join('release', pkg.version, artifact.installer))) hash.update(bytes)
  artifact.sha256 = hash.digest('hex')
  if (process.env.GITHUB_WORKFLOW === 'CI' && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await appendFile(process.env.GITHUB_OUTPUT,
      'installer_sha256=' + artifact.sha256 + '\nclient_sha256=' + runtime.automation.cliSha256 + '\n')
  }
}
console.log('Installed application smoke check passed:', JSON.stringify({
  sourceCommit: process.env.GITHUB_SHA, ...artifact,
  version: runtime.version, electron: runtime.electron, arch: runtime.arch, automation: runtime.automation,
  installedPathsVerified: true, profileRemoved: true,
}))
