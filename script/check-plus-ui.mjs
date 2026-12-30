// Real Electron/preload/React shell with simulated device/session IPC; no phone I/O.
// Usage: node script/check-plus-ui.mjs [evidence-directory] [electron-executable]
import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const directory = path.resolve(process.argv[2] || 'docs/scrcpy-plus/evidence')
await mkdir(directory, { recursive: true })
const temporary = await mkdtemp(path.join(tmpdir(), 'plus-ui-'))
const sockets = new Set()
const server = createServer(socket => {
  sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {})
  const send = value => { const body = Buffer.from(value), size = Buffer.alloc(4); size.writeUInt32BE(body.length); socket.write(Buffer.concat([size, body])) }
  const hello = Buffer.alloc(16); hello.write('OHOS HDC'); send(hello)
  let data = Buffer.alloc(0), first = true
  socket.on('data', chunk => {
    data = Buffer.concat([data, chunk])
    while (data.length >= 4 && data.length >= data.readUInt32BE(0) + 4) {
      const size = data.readUInt32BE(0), body = data.subarray(4, size + 4); data = data.subarray(size + 4)
      if (first) { first = false; continue }
      if (body.toString() === 'list targets') send('[Empty]')
    }
  })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const report = { scope: 'Real Electron UI shell with simulated device/session IPC; no physical phone or backend acceptance', cases: [] }
let application
try {
  for (const language of ['en-US', 'zh-CN']) {
    const profile = path.join(temporary, language)
    await mkdir(path.join(profile, 'data'), { recursive: true })
    await writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({ language, theme: 'dark' }))
    // A wrapper sets the profile before share/main derives its config path.
    const entry = path.join(temporary, `entry-${language}.cjs`)
    await writeFile(entry, `require('electron').app.setPath('userData', ${JSON.stringify(profile)}); require(${JSON.stringify(path.resolve('dist/main/index.js'))});`)
    application = await _electron.launch({
      executablePath: process.argv[3] || createRequire(import.meta.url)('electron'),
      args: [entry], env: { ...process.env, OHOS_HDC_SERVER_PORT: String(server.address().port) }, timeout: 30000,
    })
    application.process().stderr?.on('data', chunk => { void writeFile(path.join(directory, `${language}-runtime.log`), chunk, { flag: 'a' }) })
    application.process().once('exit', (code, signal) => { console.log(`${language}: Electron exit code=${code} signal=${signal}`) })
    await application.evaluate(({ ipcMain, BrowserWindow }) => {
      const targets = [
        { key: 'harmony:a', name: 'HUAWEI Mate 80', platform: 'harmony', state: 'ready', connectionGeneration: 1 },
        { key: 'android:a', name: 'Pixel 9', platform: 'android', state: 'ready' },
        { key: 'android:b', name: 'Pixel 9', platform: 'android', state: 'unauthorized' },
        { key: 'android:c', name: 'Offline', platform: 'android', state: 'offline' },
        { key: 'ios:01234567-1234567890abcdef', name: 'iPhone Fixture', platform: 'ios', state: 'ready', transport: 'usb' },
        { key: 'ios:airplay-receiver', name: 'AirPlay', platform: 'ios', transport: 'receiver', state: 'waiting' },
      ]
      targets.push(
        { key: 'android:running', name: 'Mi 10 Ultra', platform: 'android', state: 'ready', transport: 'usb' },
        { key: 'harmony:running', name: 'nova 15', platform: 'harmony', state: 'ready', transport: 'usb' },
      )
      const sessions = targets.filter(t => t.key.endsWith(':running')).map(t => ({ id: t.key, deviceKey: t.key, name: t.name, platform: t.platform, state: 'running' }))
      let layout = 'independent'
      globalThis.__plusLayouts = []; globalThis.__plusFocused = []; globalThis.__plusOverviewReads = []
      globalThis.__plusDiscoveryReads = 0; globalThis.__plusTargets = targets; globalThis.__plusSessions = sessions
      for (const channel of ['getDevices', 'showScreencast', 'getMirrorSessions', 'stopMirrorSession', 'applyMirrorLayout', 'getMirrorLayout', 'focusMirror', 'getDeviceOverview', 'ios:workspace', 'ios:cancelWorkspace', 'ios:wdaSnapshot']) ipcMain.removeHandler(channel)
      ipcMain.removeHandler('getBundles')
      ipcMain.removeHandler('getBundleInfos')
      ipcMain.removeHandler('inputKey')
      globalThis.__remoteKeys = []
      ipcMain.handle('inputKey', (_, key, code) => { globalThis.__remoteKeys.push([key, code]) })
      ipcMain.handle('getBundles', () => ({ names: ['org.example.fallback'], scope: { platform: 'harmony', connectionGeneration: 1 } }))
      ipcMain.handle('getBundleInfos', () => [{
        bundleName: 'org.example.fallback', label: 'Fallback fixture', icon: '', versionName: '1',
      }])
      const logs = new Map()
      globalThis.__iosMutations = []
      ipcMain.handle('ios:workspace', (event, key, request, id) => {
        if (!targets.some(t => t.platform === 'ios' && t.transport === 'usb' && t.key === key)) throw Error('wrong device')
        switch (request.op) {
          case 'apps': return [{ name: 'Fixture App', bundleId: 'org.example.fixture', user: true, version: '1', fileSharing: true }]
          case 'processes': return [{ name: 'Fixture App', pid: 42, bundleId: 'org.example.fixture' }]
          case 'files': return request.path === '/' ? [{ name: 'Folder', isDirectory: true }] : [{ name: 'fixture.txt', isDirectory: false, size: 7 }]
          case 'webPages': return [{ app: 'Safari', title: 'Fixture page', targetId: 'page1', url: 'https://example.org' }]
          case 'webDom': return [{ html: '<html>fixture</html>', truncated: false }]
          case 'logs': {
            event.sender.send('ios:workspaceLogs', id, [{ timestamp: '10:00', process: 'Fixture', pid: 42, level: 'Info', message: 'fixture log line' }])
            return new Promise(resolve => logs.set(id, resolve))
          }
          default: globalThis.__iosMutations.push(request.op); return []
        }
      })
      ipcMain.handle('ios:cancelWorkspace', (_event, id) => { logs.get(id)?.([]); logs.delete(id) })
      ipcMain.handle('ios:wdaSnapshot', (_event, _key, panel) => ({
        png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/avkAAAAASUVORK5CYII=',
        width: 1, height: 1, screenWidth: 1, screenHeight: 1,
        elements: panel === 'layout' ? [{ type: 'XCUIElementTypeButton', name: 'Fixture element', depth: 0 }] : undefined,
      }))
      ipcMain.removeHandler('runDeviceFiles')
      ipcMain.removeHandler('cancelDeviceFiles')
      ipcMain.removeHandler('android:selectTools')
      let generation = 80
      globalThis.__androidFileLists = []
      ipcMain.handle('android:selectTools', (_, key) => key ? ++generation : undefined)
      ipcMain.handle('cancelDeviceFiles', () => {})
      ipcMain.handle('runDeviceFiles', (_event, key, request) => {
        const home = key === 'android:a' ? '/sdcard' : ['harmony:a', 'harmony:running'].includes(key) ? '/data/local/tmp' : null
        if (!home || request.op !== 'list') throw Error('Unexpected file workspace request')
        const entries = request.path === home
          ? [{ name: 'Fixture Folder', isDirectory: true, kind: 'directory' },
            { name: 'fixture.txt', isDirectory: false, kind: 'file' },
            { name: 'second.txt', isDirectory: false, kind: 'file' }]
          : []
        if (key === 'android:a') globalThis.__androidFileLists.push(generation)
        return { status: 'listed', entries, connectionGeneration: key === 'android:a' ? generation : undefined }
      })
      ipcMain.handle('getDevices', () => { globalThis.__plusDiscoveryReads++; return { targets, errors: [] } })
      ipcMain.handle('showScreencast', (_, key) => {
        const target = targets.find(target => target.key === key)
        if (!sessions.some(item => item.deviceKey === key)) sessions.push({ id: key, deviceKey: key, name: target.name, platform: target.platform, state: target.transport === 'receiver' ? 'waiting' : 'running' })
      })
      ipcMain.handle('getMirrorSessions', () => sessions)
      ipcMain.handle('getMirrorLayout', () => layout)
      ipcMain.handle('focusMirror', (_, key) => { globalThis.__plusFocused.push(key) })
      ipcMain.handle('applyMirrorLayout', (_, request) => { globalThis.__plusLayouts.push(request); layout = request.layout })
      ipcMain.handle('stopMirrorSession', (_, id) => { const index = sessions.findIndex(item => item.id === id); if (index >= 0) sessions.splice(index, 1) })
      ipcMain.handle('getDeviceOverview', (_, key) => {
        globalThis.__plusOverviewReads.push(key)
        const target = targets.find(target => target.key === key)
        if (target.platform === 'ios') return {name:target.name,brand:'Apple',model:'iPhone14,5',osVersion:'iOS 26.4',buildVersion:'24E1',hardwareModel:'D17AP',abi:'arm64e',udid:'fixture-udid'}
        return { name: target.name, brand: target.platform === 'android' ? 'Google' : 'HUAWEI', model: target.name,
          osVersion: target.platform === 'android' ? 'Android 16 (API 36)' : '', processor: 'ARM', abi: 'arm64-v8a', memTotal: 8589934592, physicalResolution: '1080x2400', serialNum: 'fixture', kernelVersion: '6.1' }
      })
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('changeTarget')
    })
    const page = await application.firstWindow(); page.setDefaultTimeout(15000)
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.locator('[data-workspace]').waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[data-device-row]').length === 5 && document.querySelectorAll('[data-session-row]').length === 2)
    const feature = page.locator('[data-navigation="devices"]')
    assert.equal(await feature.locator('svg').count(), 1)
    assert.equal(await page.locator('nav [data-navigation]').count(), 14)
    assert.equal(await page.locator('nav [data-navigation="assistant"]').count(), 1)
    assert.equal(await page.locator('nav [data-navigation="quality"]').count(), 1)
    assert.equal(await page.locator('nav [data-navigation="projects"]').count(), 1)
    assert.equal(await page.locator('nav [data-navigation="tools"]').count(), 1)
    assert.equal(await page.locator('nav [data-navigation="home"]').count(), 1)
    const sidebarCases = []
    for (const width of [960, 1280]) {
      await application.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 850), width)
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => main.setSettingsStore('theme', theme), theme)
        await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
        const geometry = await feature.evaluate(node => {
          const rect = node.getBoundingClientRect(), sidebar = node.closest('aside').getBoundingClientRect()
          const svg = node.querySelector('svg').getBoundingClientRect()
          return { inside: rect.left >= sidebar.left && rect.right <= sidebar.right, iconVisible: svg.width >= 30 && svg.height >= 30, scrollFits: node.scrollWidth <= node.clientWidth }
        })
        assert.equal(geometry.inside, true); assert.equal(geometry.iconVisible, true); assert.equal(geometry.scrollFits, true)
        await page.screenshot({ path: path.join(directory, `${language}-sidebar-${width}-${theme}.png`) })
        sidebarCases.push({ width, theme, ...geometry })
      }
    }
    assert.equal(await page.locator('aside #workspace-device').count(), 0)
    assert.equal(await page.locator('[data-device-row="android:b"] input').isDisabled(), true)
    assert.equal(await page.locator('[data-device-row="android:c"] input').isDisabled(), true)
    assert.equal(await page.locator('[data-action="start-selected"]').isDisabled(), true)
    await page.locator('[data-device-row="android:a"] input').check()
    await page.locator('[data-device-row="harmony:a"] input').check()
    await page.screenshot({ path: path.join(directory, `${language}-unavailable-devices.png`) })
    // Match the three-available/two-running layout including USB iOS for visual comparison.
    await application.evaluate(({ BrowserWindow }) => {
      const targets = globalThis.__plusTargets
      globalThis.__plusUnavailable = targets.filter(t => t.state === 'unauthorized' || t.state === 'offline')
      for (let i = targets.length - 1; i >= 0; i--) if (globalThis.__plusUnavailable.includes(targets[i])) targets.splice(i, 1)
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('changeTarget')
    })
    await page.waitForFunction(() => document.querySelectorAll('[data-device-row]').length === 3)
    // Themes must use identical geometry, including after responsive reflow.
    for (const width of [960, 1280]) {
      await application.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 850), width)
      let previous
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => main.setSettingsStore('theme', theme), theme)
        await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
        const geometry = await page.locator('[data-mirror-workspace]').evaluate(node => ({
          fits: node.scrollWidth <= node.clientWidth,
          rows: [...node.querySelectorAll('[data-device-row], [data-session-row], [data-layout], [data-action="start-selected"]')].map(item => {
            const { x, y, width, height } = item.getBoundingClientRect(); return { x, y, width, height }
          }),
        }))
        assert.equal(geometry.fits, true)
        if (previous) assert.deepEqual(geometry.rows, previous.rows)
        previous = geometry
        await page.screenshot({ path: path.join(directory, `${language}-mirrors-${width}-${theme}.png`) })
      }
    }
    await application.evaluate(({ BrowserWindow }) => {
      globalThis.__plusTargets.push(...globalThis.__plusUnavailable)
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('changeTarget')
    })
    await page.waitForFunction(() => document.querySelectorAll('[data-device-row]').length === 5)
    await page.locator('[data-action="start-selected"]').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-session-row]').length === 4)
    await page.locator('[data-session-row="android:a"] [data-action="focus"]').click()
    assert.equal(await application.evaluate(() => globalThis.__plusFocused.at(-1)), 'android:a')
    assert.equal(await page.locator('[data-layout]').count(), 2)
    for (const layout of ['merged', 'independent']) {
      await page.locator(`[data-layout="${layout}"]`).click()
      await page.waitForFunction(value => document.querySelector(`[data-layout="${value}"]`)?.getAttribute('aria-pressed') === 'true', layout)
      const request = await application.evaluate(() => globalThis.__plusLayouts.at(-1))
      assert.equal(request.layout, layout); assert.equal(request.deviceKeys, undefined)
    }
    await page.locator('[data-session-row="android:a"] [data-action="stop"]').click()
    await page.locator('[data-device-row="android:a"]').waitFor()
    assert.equal((await page.evaluate(() => main.getMirrorSessions())).length, 3)
    assert.equal(await page.locator('[data-action="start-receiver"]').count(), 0)
    // One selector now lives inside Overview, including both supported platforms.
    await page.locator('[data-navigation="overview"]').click()
    const overviewPicker = page.locator('#workspace-device')
    await overviewPicker.selectOption('android:a')
    await page.waitForFunction(() => document.querySelector('[data-overview-field="ohosVersion"]')?.textContent === 'Android 16 (API 36)')
    const androidOverview = await page.locator('#panel-overview').innerText()
    assert.match(androidOverview, language === 'zh-CN' ? /Android.*应用.*文件/ : /Android.*apps.*files/i)
    assert.doesNotMatch(androidOverview, /仅支持鸿蒙|HarmonyOS only/i)
    assert.equal(await page.locator('[data-navigation="shell"]').isDisabled(), false)
    assert.equal(await overviewPicker.locator('option').count(), 7)
    const androidLabels = await overviewPicker.locator('optgroup[label="Android"] option')
      .evaluateAll(options => Object.fromEntries(options.map(option => [option.value, option.textContent])))
    assert.deepEqual(androidLabels, {
      'android:a': 'Pixel 9 · 1', 'android:b': 'Pixel 9 · 2', 'android:c': 'Offline', 'android:running': 'Mi 10 Ultra',
    })
    const pickerHint = await overviewPicker.getAttribute('aria-describedby')
    assert.ok(pickerHint)
    assert.match(await page.locator(`#${pickerHint}`).innerText(), language === 'zh-CN' ? /部分设备同名或未命名/ : /Some devices have the same name or no name/)
    const readCount = await application.evaluate(() => globalThis.__plusOverviewReads.length)
    await page.evaluate(() => { window.__overviewField = document.querySelector('[data-overview-field="name"]') })
    for (let index = 0; index < 3; index++) {
      await page.locator('#panel-overview [data-action="refresh-devices"]').click()
      await page.waitForFunction(() => !document.querySelector('#panel-overview [data-action="refresh-devices"]').disabled)
    }
    // Let two real five-second Store polling cycles run; no overview reload.
    const pollingObserved = await application.evaluate(() => new Promise(resolve => {
      const initial = globalThis.__plusDiscoveryReads
      const timer = setInterval(() => {
        if (globalThis.__plusDiscoveryReads >= initial + 2) { clearInterval(timer); clearTimeout(deadline); resolve(true) }
      }, 100)
      const deadline = setTimeout(() => { clearInterval(timer); resolve(false) }, 12000)
    }))
    assert.equal(pollingObserved, true)
    assert.equal(await overviewPicker.inputValue(), 'android:a')
    assert.equal(await overviewPicker.getAttribute('title'), androidLabels['android:a'])
    assert.equal(await application.evaluate(() => globalThis.__plusOverviewReads.length), readCount)
    assert.equal(await page.evaluate(() => window.__overviewField === document.querySelector('[data-overview-field="name"]')), true)
    await page.waitForFunction(() => !document.querySelector('.ui-notification-item'))
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => main.setSettingsStore('theme', theme), theme)
        await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
      await page.screenshot({ path: path.join(directory, `${language}-overview-android-${theme}.png`) })
    }
    await page.locator('[data-navigation="files"]').click()
    const filePanel = page.locator('#panel-files')
    const chineseFiles = language === 'zh-CN'
    const fileTitle = chineseFiles ? '文件' : 'Files'
    const filePath = filePanel.getByRole('textbox', { name: chineseFiles ? '设备路径' : 'Device path' })
    const fixtureFolder = filePanel.getByRole('button', { name: 'Fixture Folder' })
    assert.equal(await page.locator('[data-navigation="files"]').getAttribute('aria-label'), fileTitle)
    assert.equal(await filePanel.locator('h1').innerText(), fileTitle)
    await fixtureFolder.waitFor()
    assert.equal(await filePath.inputValue(), '/sdcard')
    const renameFile = filePanel.getByRole('button', { name: chineseFiles ? '重命名' : 'Rename', exact: true })
    const download = filePanel.getByRole('button', { name: chineseFiles ? '下载' : 'Download', exact: true })
    const deleteFile = filePanel.getByRole('button', { name: chineseFiles ? '删除' : 'Delete', exact: true })
    const folderCheck = filePanel.getByRole('checkbox', { name: 'Fixture Folder', exact: true })
    const firstFile = filePanel.getByRole('checkbox', { name: 'fixture.txt', exact: true })
    const secondFile = filePanel.getByRole('checkbox', { name: 'second.txt', exact: true })
    await folderCheck.check()
    assert.equal(await renameFile.isDisabled(), true)
    assert.equal(await download.isDisabled(), true)
    await firstFile.check()
    assert.equal(await folderCheck.isChecked(), false)
    assert.equal(await renameFile.isDisabled(), false)
    assert.equal(await deleteFile.isDisabled(), false)
    await secondFile.check()
    assert.equal(await firstFile.isChecked(), true)
    assert.equal(await download.isDisabled(), false)
    assert.equal(await renameFile.isDisabled(), true)
    assert.equal(await deleteFile.isDisabled(), true)
    // Leaving the tools releases this ADB transport. Returning opens a
    // different connection with the very same key, paths and filenames.
    await page.locator('[data-navigation="overview"]').click()
    await page.locator('[data-navigation="files"]').click()
    await filePanel.locator('input[aria-label="fixture.txt"]:not(:checked)').waitFor()
    assert.equal(await secondFile.isChecked(), false)
    assert.equal(await download.isDisabled(), true)
    assert.deepEqual(await application.evaluate(() => globalThis.__androidFileLists), [81, 82])
    await fixtureFolder.click()
    await filePanel.getByText(chineseFiles ? '此文件夹为空。' : 'This folder is empty.').waitFor()
    assert.equal(await filePath.inputValue(), '/sdcard/Fixture Folder')
    const filePicker = filePanel.locator('#file-workspace-device')
    const harmonyChoices = filePicker.locator('optgroup[label="HarmonyOS"] option')
    assert.deepEqual(await harmonyChoices.allTextContents(), ['HUAWEI Mate 80', 'nova 15'])
    await filePicker.selectOption({ label: 'nova 15' })
    await fixtureFolder.waitFor()
    assert.equal(await filePicker.getAttribute('title'), 'nova 15')
    // Both devices have identical paths and filenames. Selection belongs to one device.
    await firstFile.check()
    await secondFile.check()
    assert.equal(await firstFile.isChecked(), true)
    assert.equal(await download.isDisabled(), false)
    await filePicker.selectOption({ label: 'HUAWEI Mate 80' })
    await fixtureFolder.waitFor()
    assert.equal(await filePicker.getAttribute('title'), 'HUAWEI Mate 80')
    assert.equal(await filePath.inputValue(), '/data/local/tmp')
    assert.equal(await firstFile.isChecked(), false)
    assert.equal(await secondFile.isChecked(), false)
    assert.equal(await download.isDisabled(), true)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => main.setSettingsStore('theme', theme), theme)
      await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
      await page.screenshot({ path: path.join(directory, `${language}-files-${theme}.png`) })
    }
    await page.locator('[data-navigation="overview"]').click()
    await page.locator('#workspace-device').selectOption('ios:01234567-1234567890abcdef')
    await page.waitForFunction(()=>document.querySelector('[data-overview-field="ohosVersion"]')?.textContent==='iOS 26.4')
    assert.equal(await page.locator('[data-navigation="shell"]').isDisabled(),false)
    assert.equal(await page.locator('#workspace-device option[value="ios:airplay-receiver"]').count(),0)
    assert.equal(await page.locator('[data-overview-field="model"]').innerText(),'iPhone14,5')
    assert.equal(await page.locator('[data-overview-field="serialNum"]').evaluate(n=>n.closest('button').disabled),true)
    for (const theme of ['light','dark']) {
      await page.evaluate(theme=>main.setSettingsStore('theme',theme),theme)
      await page.waitForFunction(theme=>document.querySelector('[data-workspace]').dataset.theme===theme,theme)
      const mask = await page.locator('[data-navigation="shell"] .icon-file').evaluate(node => {
        const icon = getComputedStyle(node, '::before')
        return { image: icon.maskImage, color: icon.backgroundColor, text: getComputedStyle(node).color }
      })
      assert.match(mask.image, /svg/)
      assert.equal(mask.color, mask.text)
      await page.screenshot({path:path.join(directory,`${language}-overview-ios-${theme}.png`)})
    }
    const navigate = async id => page.locator('[data-navigation="' + id + '"]').click()
    await navigate('application')
    await page.getByText('Fixture App', { exact: true }).waitFor()
    await page.locator('[data-ios-tool="application"] li button').last().click()
    await page.locator('[data-confirm-cancel]').click()
    assert.deepEqual(await application.evaluate(() => globalThis.__iosMutations), [])
    await navigate('process')
    await page.getByText('Fixture App', { exact: true }).waitFor()
    await navigate('shell')
    await page.getByRole('button', { name: 'Folder /' }).click()
    await page.getByText('fixture.txt').waitFor()
    await navigate('hilog')
    await page.locator('[data-ios-tool="hilog"] pre').filter({ hasText: 'fixture log line' }).waitFor()
    await navigate('webview')
    await page.getByRole('button', { name: /Fixture page/ }).click()
    await page.locator('[data-ios-web] pre').filter({ hasText: '<html>fixture</html>' }).waitFor()
    await navigate('screenshot')
    await page.locator('[data-ios-wda-panel="screenshot"] svg').waitFor()
    await navigate('layout')
    await page.getByText('Fixture element', { exact: true }).first().waitFor()
    await navigate('overview')
    await page.locator('#workspace-device').selectOption('harmony:a')
    await page.waitForFunction(() => document.querySelector('[data-overview-field="name"]')?.textContent === 'HUAWEI Mate 80')
    assert.equal(await page.locator('[data-navigation="shell"]').isDisabled(), false)
    await page.screenshot({ path: path.join(directory, `${language}-overview-harmony.png`) })
    await page.locator('#panel-overview .icon-remote-controller').click()
    const pad = page.getByRole('dialog').filter({ has: page.locator('[data-keycode="2016"]') })
    await pad.waitFor()
    const codes = [2012, 2014, 2016, 2015, 2013]
    const remoteCases = []
    for (const width of [960, 1280]) {
      await application.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 850), width)
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => main.setSettingsStore('theme', theme), theme)
        await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
        const positions = await pad.evaluate((dialog, codes) => codes.map(code => {
          const node = dialog.querySelector(`[data-keycode="${code}"]`)
          const rect = node.getBoundingClientRect()
          const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
          return { x, y, hit: document.elementFromPoint(x, y)?.closest('button') === node }
        }), codes)
        const [up, left, center, right, down] = positions
        assert.ok(up.y < center.y && center.y < down.y && left.x < center.x && center.x < right.x)
        assert.ok([up, down].every(p => Math.abs(p.x - center.x) < 1))
        assert.ok([left, right].every(p => Math.abs(p.y - center.y) < 1))
        for (const [index, code] of codes.entries()) {
          assert.ok(positions[index].hit, `Remote key ${code} must receive its own center click`)
          await pad.locator(`[data-keycode="${code}"]`).click()
        }
        assert.deepEqual(await application.evaluate(() => globalThis.__remoteKeys.splice(0)), codes.map(code => ['harmony:a', code]))
        remoteCases.push({ width, theme, positions })
      }
    }
    await page.keyboard.press('Escape')
    await pad.waitFor({ state: 'hidden' })
    await navigate('application')
    const fixtureItem = page.locator('[data-application-item="org.example.fallback"]')
    async function checkFallback(image) {
      await image.waitFor()
      const result = await image.evaluate(async img => {
        await img.decode()
        return [new URL(img.currentSrc).pathname.split('/').pop(), img.naturalWidth, img.naturalHeight]
      })
      assert.match(result[0], /^default-icon-.*\.svg$/)
      assert.deepEqual(result.slice(1), [144, 144])
    }
    await checkFallback(fixtureItem.locator('img'))
    await page.locator('[data-action="list-view"]').click()
    await checkFallback(fixtureItem.locator('img'))
    await fixtureItem.press('Enter')
    await checkFallback(page.getByRole('dialog').locator('img'))
    await page.keyboard.press('Escape')
    assert.equal((await page.evaluate(() => main.getMirrorSessions())).length, 3)
    await page.locator('[data-action="settings"]').click()
    await page.screenshot({ path: path.join(directory, `${language}-settings.png`) })
    // Change the real persisted preference while both renderer pages stay mounted.
    const sessionSnapshot = await page.evaluate(() => main.getMirrorSessions())
    const processId = await application.evaluate(() => process.pid)
    const auxiliaryPromise = application.waitForEvent('window')
    await page.evaluate(() => main.showProcess())
    const auxiliary = await auxiliaryPromise
    await auxiliary.locator('.ui-data-grid-header').waitFor()
    await auxiliary.evaluate(() => { window.__languageGrid = document.querySelector('.ui-data-grid') })
    await page.locator('#settings-hdc-path').fill('/unsaved/language-test')
    await page.evaluate(() => { window.__languageInput = document.querySelector('#settings-hdc-path') })
    const liveLanguageCases = []
    for (const choice of [language === 'en-US' ? 'zh-CN' : 'en-US', language, 'system']) {
      await page.locator('[data-settings] select').first().selectOption(choice)
      await page.waitForFunction(() => !document.querySelector('[data-settings] select').disabled)
      const resolved = await page.evaluate(() => main.getLanguage())
      await page.waitForFunction(locale => document.documentElement.lang === locale, resolved)
      await auxiliary.waitForFunction(locale => document.documentElement.lang === locale, resolved)
      const chinese = resolved === 'zh-CN'
      assert.equal(await page.locator('[data-settings] h1').innerText(), chinese ? '设置' : 'Settings')
      assert.match(await auxiliary.locator('.ui-data-grid-header').innerText(), chinese ? /进程名称/ : /Process Name/)
      assert.equal(await auxiliary.title(), chinese ? '进程管理器' : 'Process Manager')
      const menus = await application.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label))
      assert.ok(menus.includes(chinese ? '工具' : 'Tools'))
      assert.equal(await page.locator('#settings-hdc-path').inputValue(), '/unsaved/language-test')
      assert.equal(await page.evaluate(() => window.__languageInput === document.querySelector('#settings-hdc-path')), true)
      assert.equal(await auxiliary.evaluate(() => window.__languageGrid === document.querySelector('.ui-data-grid')), true)
      assert.deepEqual(await page.evaluate(() => main.getMirrorSessions()), sessionSnapshot)
      assert.equal(await application.evaluate(() => process.pid), processId)
      assert.equal(await page.evaluate(() => main.getSettingsStore('language')), choice)
      await page.screenshot({ path: path.join(directory, `${language}-live-${choice}.png`) })
      liveLanguageCases.push({ choice, resolved, statePreserved: true, menuAndAuxiliaryTranslated: true })
    }
    await auxiliary.close()
    assert.deepEqual(errors, [])
    report.cases.push({ language, liveLanguageCases, sidebarCases, remoteCases,
      batchSelection: true, distinctDeviceLabels: true, fileMultiSelection: true, focusWithoutRestart: true, layoutScopeAllSessions: true, stopIsolation: true,
      filePanels: ['android', 'harmony'], androidReconnectClearsSelection: true, iosReceiverAbsent: true, overviewPlatforms: ['android', 'harmony', 'ios-usb'], iosToolPanels: ['application','process','shell','hilog','webview','screenshot','layout'], repeatedDiscoveryPreservesOverview: true,
      sameGeometryInBothThemes: true, runtime: await application.evaluate(() => process.versions.electron), passed: true })
    await application.close(); application = undefined
  }
  report.passed = true
} catch (error) {
  report.passed = false
  report.error = error.message
  throw error
} finally {
  if (application) await application.close()
  for (const socket of sockets) socket.destroy()
  await new Promise(resolve => server.close(resolve))
  await rm(temporary, { recursive: true, force: true })
  await writeFile(path.join(directory, 'ui.json'), JSON.stringify(report, null, 2) + '\n')
}
