// SPDX-License-Identifier: MIT
import { app, screen, session, type BrowserWindow } from 'electron'
import type { MirrorLayoutRequest } from 'common/types'
import { favoriteReferences, type HomeFavorite } from 'common/deviceIdentity'
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { create, loadPage, sendAll } from 'share/main/lib/window'
import { getCurrentDevice, mirrorSessions, startSelected } from '../lib/devices'
import { restoreGroup } from './restoreGroup'
import type { RestoreRequest } from 'common/mirrorGroup'
import { getMainStore, getSettingsStore } from '../lib/store'
import { closingForUpdate, recoveringFromUpdate } from '../lib/updateQuit'
import { arrangeMirrors } from './arrangeMirrors'
import { getMergedArrangement, getMergedMirrorWindow, showMergedMirrors } from './mergedMirrors'
import { applyMirrorLayout, focusMirror, getMirrorLayout } from './mirrorLayout'
import * as screencast from './screencast'

const logger = log('mainWin')
let mainWindow: BrowserWindow | undefined
let registered = false
let exiting = false

function sources() {
  return [...screencast.getSources(), ...mirrorSessions.getSources()]
}

export function currentMirrorLayout() {
  return getMirrorLayout(sources)
}

export function focusWorkspaceMirror(key: string) {
  return focusMirror(key, sources)
}

function workspaceArea() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return screen.getDisplayMatching(mainWindow.getBounds()).workArea
  }
}

export function setWorkspaceLayout(request: MirrorLayoutRequest) {
  const area = workspaceArea()
  if (!area) throw new Error('Main window unavailable')
  applyMirrorLayout(request, sources, area)
}

function groupLayout(request: Pick<RestoreRequest, 'layout' | 'paneLayout'>, deviceKeys: string[]) {
  const area = workspaceArea()
  if (!area) throw new Error('Main window unavailable')
  const selected = sources().filter(source => deviceKeys.includes(source.deviceKey))
  if (selected.length !== deviceKeys.length || new Set(selected.map(s => s.deviceKey)).size !== deviceKeys.length)
    throw new Error('Mirror windows changed')
  // Keep only these window lifetimes, without retaining closed sessions in the merged host.
  const windows = new WeakSet(selected.map(source => source.window))
  const live = () => sources().filter(source => windows.has(source.window))
  for (const source of selected) source.claimGui?.()
  const paneLayout = request.layout === 'merged' ? request.paneLayout ?? 'row' : undefined
  applyMirrorLayout({ layout: request.layout, deviceKeys }, live, area, paneLayout)
}

export const workspaceMirrors = {
  current: getCurrentDevice,
  sessions: () => [...screencast.listSessions(), ...mirrorSessions.list()],
  start: (key: string) => startSelected(key, true),
  hasMerged: () => !!getMergedMirrorWindow(),
  layout: (layout: RestoreRequest['layout'], keys: string[]) => groupLayout({ layout }, keys),
}

function registerWorkspace() {
  const main = getMainStore()
  const settings = getSettingsStore()
  handleEvent('getMainStore', key => main.get(key))
  handleEvent('getHomeFavorites', () => {
    const items: HomeFavorite[] = []
    main.each((value, key) => items.push(...favoriteReferences(value, key)), 'appFavorites/')
    return items
  })
  handleEvent('setMainStore', (key, value) => main.set(key, value))
  handleEvent('getSettingsStore', key => settings.get(key))
  handleEvent('setSettingsStore', (key, value) => { settings.set(key, value) })
  main.on('change', (key, value) => sendAll('changeMainStore', key, value))
  settings.on('change', (key, value) => sendAll('changeSettingsStore', key, value))

  handleEvent('showScreencast', key => startSelected(key || main.get('target')?.key))
  handleEvent('showMergedMirrors', () => showMergedMirrors(sources))
  handleEvent('focusMirror', (key: string, attachment?: number) => attachment === undefined
    ? focusWorkspaceMirror(key) : focusMirror(key, () => mirrorSessions.getSources(attachment)))
  handleEvent('applyMirrorLayout', setWorkspaceLayout)
  handleEvent('restoreMirrorGroup', (request: RestoreRequest) => restoreGroup(request, {
    ...workspaceMirrors,
    start: startSelected,
    layout: keys => groupLayout(request, keys),
  }))
  handleEvent('getMirrorLayout', currentMirrorLayout)
  handleEvent('getMergedArrangement', getMergedArrangement)
  handleEvent('arrangeMirrors', () => {
    const area = workspaceArea()
    if (area) arrangeMirrors([...screencast.getWindows(), ...mirrorSessions.getWindows()], area)
  })

  const requests = session.defaultSession.webRequest
  requests.onBeforeSendHeaders({ urls: ['ws://*/*'] }, ({ requestHeaders }, done) => {
    delete requestHeaders.Origin
    done({ requestHeaders })
  })
  app.on('before-quit', () => { exiting = true })
  app.on('activate', showWin)
  app.on('second-instance', showWin)
  registered = true
}

export function showWin() {
  if (exiting || closingForUpdate || recoveringFromUpdate) return
  logger.info('show')
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    if (!mainWindow.isVisible()) mainWindow.show()
    mainWindow.focus()
    return
  }
  if (!registered) registerWorkspace()
  const workspace = create({ name: 'main', menu: true, width: 960, minWidth: 960, height: 640, minHeight: 640 })
  mainWindow = workspace
  workspace.on('closed', () => { if (mainWindow === workspace) mainWindow = undefined })
  workspace.on('close', event => {
    if (exiting || closingForUpdate) return
    if (screencast.hasWindows() || mirrorSessions.list().length > 0) {
      event.preventDefault()
      workspace.hide()
      return
    }
    app.quit()
  })
  loadPage(workspace)
}
