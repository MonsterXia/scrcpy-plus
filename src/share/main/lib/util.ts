// SPDX-License-Identifier: MIT
import { app, ipcMain, nativeTheme } from 'electron'
import { basename, dirname, resolve as resolvePath } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import pkg from '../../../../package.json'
import log from '../../common/log'
import { isDev } from '../../common/util'

// Development runs dist/main/index.js from the project. Distributions keep
// main/index.js and renderer/ together under the application root.
const development = isDev()
const mainDirectory = dirname(fileURLToPath(import.meta.url))
const appRoot = resolvePath(mainDirectory, development ? '../..' : '..')
const unpackedRoot = !development && basename(appRoot) === 'app.asar'
  ? appRoot + '.unpacked'
  : appRoot

export function resolve(relativePath: string) {
  return resolvePath(appRoot, relativePath)
}

export function resolveUnpack(relativePath: string) {
  return resolvePath(unpackedRoot, relativePath)
}

export function resolveResources(relativePath: string) {
  const directory = !development && basename(app.getAppPath()) === 'app.asar'
    ? process.resourcesPath
    : resolve('resources')
  return resolvePath(directory, relativePath)
}

export function getUserDataPath(relativePath: string) {
  const directory = development && !process.env.SCRCPY_PLUS_PROFILE
    ? resolvePath(app.getPath('appData'), pkg.productName)
    : app.getPath('userData')
  return resolvePath(directory, relativePath)
}

export function getTheme() {
  const selected = nativeTheme.themeSource
  if (selected !== 'system') return selected
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

const requests = log('handleEvent')

export function handleEvent(channel: string, handler: (...args: any[]) => unknown) {
  ipcMain.handle(channel, (_event, ...args) => {
    requests.debug(channel)
    return handler(...args)
  })
}

export function getOpenFileFromArgv(argv: string[], extension: string) {
  return argv.find(argument => argument.endsWith(extension)) ?? ''
}
