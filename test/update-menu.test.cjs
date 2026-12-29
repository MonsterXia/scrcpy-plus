const assert = require('node:assert/strict')
const { test } = require('node:test')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')

function fixture(saved = {}, translations, { mac = false, dev = false, writeFailure } = {}) {
  const effects = []
  const handlers = new Map()
  let focused
  const captureDocument = () => false
  const snapshots = []
  let menu, finish, fail
  const listeners=[]
  const pending = new Promise((resolve, reject) => { finish = resolve; fail = reject })
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync('src/main/lib/menu.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports,
    require(id) {
      if (id.endsWith('package.json')) return require('../package.json')
      if (id === 'electron') return {
        Menu: { getApplicationMenu: () => ({ getMenuItemById: id => menu.flatMap(section => section.submenu).find(item => item.id === id) }), buildFromTemplate: template => template, setApplicationMenu: value => { menu = value } },
        app: { name: 'Scrcpy Plus', quit: () => effects.push('quit') },
        dialog: { showErrorBox: (...args) => effects.push(['save-error', ...args]) },
        shell: {
          openPath: path => effects.push(['folder', path]),
          openExternal: url => effects.push(['url', url]),
        },
        webContents: { getFocusedWebContents: () => focused },
      }
      if (id === 'share/main/lib/window') return {
        getWin(name) {
          assert.equal(name, 'main')
          return { isMinimized: () => true, restore: () => effects.push('restore'),
            show: () => effects.push('show'), focus: () => effects.push('focus') }
        },
        sendTo: (name, channel) => {
          if (channel === 'openCompatibility') return effects.push([name, channel])
          assert.equal(name, 'main'); assert.equal(channel, 'refreshMenu')
          const item = menu[0].submenu[1]
          snapshots.push({ label: item.label, enabled: item.enabled !== false })
        },
      }
      if (id === '../window/screencast') return { isCaptureDocument: captureDocument }
      if (id === './store') return { getSettingsStore: () => ({ get: key => saved[key], on: (_, fn) => listeners.push(fn), set: (key, value) => { if (writeFailure) throw writeFailure; saved[key] = value; listeners.forEach(fn=>fn(key,value)) } }) }
      if (id === 'share/main/lib/updater') return { checkUpdate: () => pending }
      if (id === '@scrcpy-plus/utilities/isMac') return mac
      if (id === '@scrcpy-plus/utilities/isWindows') return !mac
      if (id === 'common/util') return { t: key => translations?.[key] || key }
      if (id === 'share/common/util') return { isDev: () => dev }
      if (id === 'share/main/lib/util') return {
        handleEvent: (name, fn) => handlers.set(name, fn),
        getUserDataPath: suffix => 'profile/' + suffix,
      }
      if (id === './screencastEdit') return {
        editWindow(command, contents, isCapture) {
          assert.equal(isCapture, captureDocument)
          effects.push([command, contents])
        },
      }
      if (id.startsWith('share/main/window/')) return {
        showWin: () => effects.push(id.split('/').at(-1)),
        debugMainProcess: () => effects.push('debug'),
      }
      throw new Error(`Unexpected import ${id}`)
    },
  })
  module.exports.init()
  snapshots.length = 0
  return { sections: () => menu, effects, handlers, focus: contents => { focused = contents }, check: () => menu[0].submenu[1], snapshots, saved, external: (key,value) => { saved[key]=value;listeners.forEach(fn=>fn(key,value)) }, rebuild: () => module.exports.init(), beta: () => menu[0].submenu.find(item => item.id === 'beta-update'), click: () => menu[0].submenu[1].click(menu[0].submenu[1]), finish, fail }
}

for (const rejected of [false, true]) {
  test(`Windows titlebar menu refreshes while checking and after ${rejected ? 'failure' : 'completion'}`, async () => {
    const f = fixture()
    const task = f.click()
    // custom-electron-titlebar copies MenuItem state only when refreshMenu is sent.
    assert.deepEqual(f.snapshots, [{ label: 'checkingForUpdates', enabled: false }])
    if (rejected) {
      f.fail(new Error('checker failed'))
      await assert.rejects(task, /checker failed/)
    } else {
      f.finish()
      await task
    }
    assert.deepEqual(f.snapshots, [
      { label: 'checkingForUpdates', enabled: false },
      { label: 'checkUpdate...', enabled: true },
    ])
  })
}


test('Beta Update defaults off and persists its checkbox choice across menu rebuilds', () => {
  const f = fixture()
  assert.equal(f.beta()?.type, 'checkbox')
  assert.equal(f.beta().checked, false)
  f.beta().click({ checked: true })
  assert.equal(f.saved.betaUpdate, true)
  f.rebuild()
  assert.equal(f.beta().checked, true)
  f.beta().click({ checked: false })
  f.rebuild()
  assert.equal(f.beta().checked, false)
})

test('a failed beta preference write restores the checked state and explains the failure', () => {
  const f = fixture({ betaUpdate: false }, undefined, { writeFailure: Error('fixture write failure') })
  const item = f.beta()
  item.checked = true
  item.click(item)
  assert.equal(item.checked, false)
  assert.equal(item.label, 'betaUpdateOff')
  assert.equal(f.saved.betaUpdate, false)
  assert.deepEqual(f.effects, [['save-error', 'betaUpdate', 'settingsSaveFailed']])
})

for (const [locale, off, on] of [
  ['en-US', 'Beta Update: Off', 'Beta Update: On'],
  ['zh-CN', '接收预发布更新：已关闭', '接收预发布更新：已开启'],
]) {
  test(`Beta Update visibly follows the saved checkbox state after clicks and rebuilds (${locale})`, () => {
    const translations = JSON.parse(fs.readFileSync(`src/common/langs/${locale}.json`, 'utf8'))
    const f = fixture({}, translations)
    assert.equal(f.beta().label, off)
    for (const [checked, label] of [[true, on], [false, off]]) {
      // Electron toggles the MenuItem before invoking our callback.
      const item = f.beta()
      item.checked = checked
      item.click(item)
      assert.equal(f.saved.betaUpdate, checked)
      assert.equal(f.beta().label, label, 'the next menu snapshot must show the new state')
      f.rebuild()
      assert.equal(f.beta().checked, checked)
      assert.equal(f.beta().label, label)
    }
  })
}

test('settings-page Beta changes update the same menu without resetting an in-flight update check',async()=>{
 const f=fixture();const checking=f.click();f.external('betaUpdate',true);assert.equal(f.beta().checked,true);assert.equal(f.beta().label,'betaUpdateOn');assert.deepEqual(f.snapshots.at(-1),{label:'checkingForUpdates',enabled:false});f.finish();await checking
})

test('release migration enables both update menu entries', () => {
  const f = fixture()
  assert.notEqual(f.check().enabled, false)
  assert.notEqual(f.beta().enabled, false)
})


for (const mac of [false, true]) {
  for (const dev of [false, true]) {
    test(`application menu commands and rebuild (mac=${mac}, dev=${dev})`, () => {
      const f = fixture({}, undefined, { mac, dev })
      const sections = () => Array.from(f.sections(), section => section.label)
      const submenu = label => f.sections().find(section => section.label === label).submenu
      const labels = group => Array.from(submenu(group), item => item.label ?? item.type)
      const entry = (group, label) => submenu(group).find(item => item.label === label)

      assert.deepEqual(sections(), ['Scrcpy Plus', ...(mac ? ['edit'] : []), 'tools', 'help'])
      assert.deepEqual(labels('Scrcpy Plus'), [
        'aboutApp', 'checkUpdate...', 'betaUpdateOff', 'separator',
        ...(mac ? ['hideApp', 'hideOthers', 'showAll', 'separator'] : []), 'quitApp',
      ])
      assert.deepEqual(labels('tools'), ['applicationLogs', 'processManager'])
      assert.deepEqual(labels('help'), [
        'compatibilityTitle', 'reportIssue', 'separator', ...(dev ? ['openUserDataDir', 'debugMainProcess'] : []), 'toggleDevtools',
      ])
      assert.equal(entry('help', 'toggleDevtools').role.toLowerCase(), 'toggledevtools')
      if (mac) assert.equal(entry('Scrcpy Plus', 'hideOthers').role.toLowerCase(), 'hideothers')
      const quit = entry('Scrcpy Plus', 'quitApp')
      assert.equal(quit.accelerator, mac ? 'Command+Q' : 'Ctrl+Q')
      entry('Scrcpy Plus', 'aboutApp').click()
      for (const item of submenu('tools')) item.click()
      entry('help', 'compatibilityTitle').click()
      entry('help', 'reportIssue').click()
      if (dev) {
        entry('help', 'openUserDataDir').click()
        entry('help', 'debugMainProcess').click()
      }
      quit.click()
      assert.deepEqual(f.effects, [
        'about', 'terminal', 'process', 'restore', 'show', 'focus', ['main', 'openCompatibility'],
        ['url', require('../package.json').bugs.url],
        ...(dev ? [['folder', 'profile/'], 'debug'] : []), 'quit',
      ])

      const original = f.sections()
      f.external('theme', 'dark')
      assert.equal(f.sections(), original)
      f.handlers.get('updateMenu')()
      const rebuilt = f.sections()
      assert.notEqual(rebuilt, original)
      f.external('language', 'zh-CN')
      assert.notEqual(f.sections(), rebuilt)
      assert.equal(f.snapshots.length, mac ? 0 : 2)
    })
  }
}

test('Mac editing commands use focused contents, then the menu window, and tolerate no window', () => {
  const f = fixture({}, undefined, { mac: true })
  const edit = f.sections().find(section => section.label === 'edit').submenu
  assert.deepEqual(Array.from(edit, item => item.role ?? item.label),
    ['cut', 'copy', 'paste', 'delete', 'selectAll'])
  assert.equal(edit[4].accelerator, 'CommandOrControl+A')
  for (const command of edit.slice(-2)) {
    f.effects.length = 0
    f.focus('capture')
    command.click(command, { webContents: 'owner' })
    f.focus(null)
    command.click(command, { webContents: 'owner' })
    command.click(command, undefined)
    assert.deepEqual(f.effects, [
      [command.label, 'capture'], [command.label, 'owner'], [command.label, undefined],
    ])
  }
})
