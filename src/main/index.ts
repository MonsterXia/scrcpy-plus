import './automation/profile'
import { app } from 'electron'
import * as menu from './lib/menu'
import * as main from './window/main'
import * as terminal from 'share/main/window/terminal'
import * as hdc from './lib/hdc'
import * as devices from './lib/devices'
import { initIosWorkspace } from './lib/devices/ios-workspace'
import { initIosWdaTools } from './lib/devices/ios-wda-tools-ipc'
import { initAndroidTools, disposeAndroidTools } from './lib/devices/androidTools'
import { getWin } from 'share/main/lib/window'
import * as updater from './lib/updater'
import * as screencastPreparation from './lib/screencastPreparation'
import log from 'share/common/log'
import 'share/main'
import { randomUUID } from 'node:crypto'
import { getUserDataPath } from 'share/main/lib/util'
import { createAutomationRuntime } from './automation/runtime'
import { startAutomationServer } from './automation/server'
import { attachAutomationLifecycle } from './automation/lifecycle'

const logger = log('main')
logger.info('start')

app.on('ready', () => {
  logger.info('app ready')

  updater.init()
  terminal.init()
  hdc.init()
  const instanceId = randomUUID()
  const service = createAutomationRuntime(instanceId, app.getVersion())
  attachAutomationLifecycle(app, () => {
    return startAutomationServer({ profilePath: getUserDataPath(''), instanceId, recoverStaleLock: true, dispatch: service.dispatch })
  }, code => logger.error(code))
  screencastPreparation.init()
  main.showWin()
  const mainWindow = getWin('main')
  if (!mainWindow) throw new Error('Main window unavailable after startup')
  const iosWorkspace = initIosWorkspace(mainWindow.webContents, devices.getCurrentDevice)
  const reconcileWdaTools = initIosWdaTools(devices.getCurrentDevice)
  devices.init(async () => {
    const results = await Promise.allSettled([iosWorkspace.stopAll(), disposeAndroidTools(), service.usbPorts.dispose(), service.iosWorkspace.dispose()])
    const failed = results.find(result => result.status === 'rejected')
    if (failed) throw failed.reason
  }, targets => {
    iosWorkspace.reconcile(targets)
    service.iosWorkspace.reconcile(targets)
    reconcileWdaTools(targets)
    service.usbPorts.reconcileIos(targets)
  })
  initAndroidTools(mainWindow.webContents)
  menu.init()
})
