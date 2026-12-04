import { dirname, resolve as absolute } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { app, ipcMain, nativeTheme } from 'electron'
import { isDev } from '../../common/util'
import log from '../../common/log'
import pkg from '../../../../package.json'

const bundleDirectory = dirname(fileURLToPath(import.meta.url))

export function resolve(relativePath: string) {
  const root = isDev() ? '../..' : '..'
  return absolute(bundleDirectory, root, relativePath)
}

export function resolveUnpack(relativePath: string) {
  const file = resolve(relativePath)
  return isDev() ? file : file.replace('app.asar', 'app.asar.unpacked')
}

export function resolveResources(relativePath: string) {
  const resource = resolve('resources/' + relativePath)
  return !isDev() && resource.includes('app.asar')
    ? absolute(process.resourcesPath, relativePath)
    : resource
}

export function getUserDataPath(relativePath: string) {
  const root = isDev() && !process.env.SCRCPY_PLUS_PROFILE
    ? absolute(app.getPath('appData'), pkg.productName)
    : app.getPath('userData')
  return absolute(root, relativePath)
}

export function getTheme() {
  if (nativeTheme.themeSource === 'system') {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  }

  return nativeTheme.themeSource
}

const logger = log('handleEvent')

export function handleEvent(channel: string, listener: (...args: any[]) => unknown) {
  ipcMain.handle(channel, (_sender, ...payload) => {
    logger.debug(channel, ...payload)
    return listener(...payload)
  })
}

export function getOpenFileFromArgv(argv: string[], extension: string) {
  return argv.find(argument => argument.endsWith(extension)) ?? ''
}
