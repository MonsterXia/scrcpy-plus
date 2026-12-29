// SPDX-License-Identifier: MIT
import { app, dialog, Menu, shell, webContents, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import isMac from '@scrcpy-plus/utilities/isMac'
import isWindows from '@scrcpy-plus/utilities/isWindows'
import { t } from 'common/util'
import { isDev } from 'share/common/util'
import { checkUpdate } from 'share/main/lib/updater'
import { getUserDataPath, handleEvent } from 'share/main/lib/util'
import { getWin, sendTo } from 'share/main/lib/window'
import * as about from 'share/main/window/about'
import * as processes from 'share/main/window/process'
import * as terminal from 'share/main/window/terminal'
import { bugs } from '../../../package.json'
import { isCaptureDocument } from '../window/screencast'
import { editWindow } from './screencastEdit'
import { getSettingsStore } from './store'

type Entry = MenuItemConstructorOptions

function notifyTitlebar() {
  if (isWindows) sendTo('main', 'refreshMenu')
}

function betaLabel(enabled: boolean) {
  return t(enabled ? 'betaUpdateOn' : 'betaUpdateOff')
}

function displayBeta(enabled: boolean) {
  const item = Menu.getApplicationMenu()?.getMenuItemById('beta-update')
  if (item) {
    item.checked = enabled
    item.label = betaLabel(enabled)
    notifyTitlebar()
  }
}

function productCommands(): Entry[] {
  const settings = getSettingsStore()
  const checked = settings.get('betaUpdate') === true
  const commands: Entry[] = [
    { label: t('aboutApp'), click: () => about.showWin() },
    {
      label: t('checkUpdate') + '...',
      async click(item) {
        item.enabled = false
        item.label = t('checkingForUpdates')
        notifyTitlebar()
        try {
          await checkUpdate()
        } finally {
          item.enabled = true
          item.label = t('checkUpdate') + '...'
          notifyTitlebar()
        }
      },
    },
    {
      id: 'beta-update',
      type: 'checkbox',
      checked,
      label: betaLabel(checked),
      click(item) {
        try {
          settings.set('betaUpdate', item.checked)
        } catch {
          displayBeta(settings.get('betaUpdate') === true)
          dialog.showErrorBox(t('betaUpdate'), t('settingsSaveFailed'))
        }
      },
    },
    { type: 'separator' },
  ]
  if (isMac) {
    commands.push(
      { role: 'hide', label: t('hideApp') },
      { role: 'hideOthers', label: t('hideOthers') },
      { role: 'unhide', label: t('showAll') },
      { type: 'separator' }
    )
  }
  commands.push({
    label: t('quitApp'),
    accelerator: isMac ? 'Command+Q' : 'Ctrl+Q',
    click: () => app.quit(),
  })
  return commands
}

function editCommands(): Entry[] {
  const edit = (command: 'selectAll' | 'delete'): Entry['click'] =>
    (_item, window) => editWindow(
      command,
      webContents.getFocusedWebContents() ?? (window as BrowserWindow | undefined)?.webContents,
      isCaptureDocument
    )
  return [
    { role: 'cut', label: t('cut') },
    { role: 'copy', label: t('copy') },
    { role: 'paste', label: t('paste') },
    { label: t('delete'), click: edit('delete') },
    { label: t('selectAll'), accelerator: 'CommandOrControl+A', click: edit('selectAll') },
  ]
}

function helpCommands(): Entry[] {
  const commands: Entry[] = [
    {
      id: 'compatibility',
      label: t('compatibilityTitle'),
      click() {
        const workspace = getWin('main')
        if (!workspace) return
        if (workspace.isMinimized()) workspace.restore()
        workspace.show()
        workspace.focus()
        sendTo('main', 'openCompatibility')
      },
    },
    { label: t('reportIssue'), click: () => shell.openExternal(bugs.url) },
    { type: 'separator' },
  ]
  if (isDev()) {
    commands.push(
      { label: t('openUserDataDir'), click: () => shell.openPath(getUserDataPath('')) },
      { label: t('debugMainProcess'), click: () => processes.debugMainProcess() }
    )
  }
  commands.push({ role: 'toggleDevTools', label: t('toggleDevtools') })
  return commands
}

function install() {
  const sections: Entry[] = [{ label: app.name, submenu: productCommands() }]
  if (isMac) sections.push({ label: t('edit'), submenu: editCommands() })
  sections.push(
    {
      label: t('tools'),
      submenu: [
        { label: t('applicationLogs'), click: () => terminal.showWin() },
        { label: t('processManager'), click: () => processes.showWin() },
      ],
    },
    { role: 'help', label: t('help'), submenu: helpCommands() }
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(sections))
  notifyTitlebar()
}

let subscribed = false

export function init() {
  if (!subscribed) {
    handleEvent('updateMenu', install)
    getSettingsStore().on('change', (key: string, value: unknown) => {
      if (key === 'language') install()
      if (key === 'betaUpdate') displayBeta(value === true)
    })
    subscribed = true
  }
  install()
}
