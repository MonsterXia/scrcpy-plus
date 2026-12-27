// SPDX-License-Identifier: MIT
import { app, BrowserWindow, ipcMain, webContents } from 'electron'
import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { url as inspectorUrl } from 'node:inspector'
import { cpus } from 'node:os'
import type { DesktopProcess } from '../../common/types'
import { t } from '../../common/i18n'
import { isDev } from '../../common/util'
import { create, loadPage } from '../lib/window'

type Sample = DesktopProcess & { managed: boolean }
type Sampler = () => Promise<DesktopProcess | void>
const providers: Sampler[] = []
const coreCount = Math.max(cpus().length, 1)
let sampling: Promise<Sample[]> | undefined
let current: BrowserWindow | undefined
let closing: Electron.Event | undefined
let reopen = false
let registered = false
let listed = new Map<number, Sample>()

export function addProcess(sample: Sampler) {
  providers.push(sample)
}

async function collect(): Promise<Sample[]> {
  const byPid = new Map<number, WebContents>()
  for (const contents of webContents.getAllWebContents()) {
    if (!contents.isDestroyed()) byPid.set(contents.getOSProcessId(), contents)
  }
  const rows: Sample[] = app.getAppMetrics().map(metric => {
    const contents = byPid.get(metric.pid)
    return {
      pid: metric.pid,
      type: metric.type,
      creationTime: metric.creationTime,
      name: metric.pid === process.pid ? t('mainProcess')
        : contents?.getTitle() || metric.name || metric.serviceName || '',
      cpu: metric.cpu.percentCPUUsage * coreCount,
      memory: metric.memory.workingSetSize,
      webContentsId: contents?.id,
      managed: true,
    }
  })
  for (const provider of providers.slice()) {
    const extra = await provider()
    if (extra) rows.push({ ...extra, managed: false })
  }
  return rows
}

function sample() {
  sampling ??= collect().finally(() => { sampling = undefined })
  return sampling
}

export async function getCpuAndMem() {
  const rows = await sample()
  let cpu = 0
  let memory = 0
  for (const row of rows) {
    cpu += row.cpu
    memory += row.memory
  }
  return { cpu: cpu / coreCount, memory }
}

let inspector: BrowserWindow | undefined

export function debugMainProcess() {
  if (!isDev()) return
  const address = inspectorUrl()
  if (!address) return
  const endpoint = new URL(address)
  if (endpoint.protocol !== 'ws:' || !['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname)) return
  if (inspector && !inspector.isDestroyed()) {
    focus(inspector)
    return
  }
  const win = new BrowserWindow({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  inspector = win
  win.once('closed', () => { if (inspector === win) inspector = undefined })
  const query = new URLSearchParams({ ws: endpoint.host + endpoint.pathname })
  void win.loadURL('devtools://devtools/bundled/js_app.html?' + query).catch(() => {
    if (!win.isDestroyed()) win.destroy()
  })
}

function owner(event: IpcMainInvokeEvent) {
  return current && !current.isDestroyed() && current.webContents === event.sender &&
    event.senderFrame === current.webContents.mainFrame
}

function installHandlers() {
  if (registered) return
  registered = true
  ipcMain.handle('getProcessData', async event => {
    const rows = await sample()
    if (owner(event)) listed = new Map(rows.filter(row => row.managed).map(row => [row.pid, row]))
    return rows
  })
  ipcMain.handle('killProcess', (event, pid: number, creationTime?: number) => {
    if (!owner(event) || !Number.isSafeInteger(pid) || pid <= 0) return
    const row = listed.get(pid)
    if (!row || (creationTime !== undefined && creationTime !== row.creationTime)) return
    if (!app.getAppMetrics().some(metric => metric.pid === pid && metric.creationTime === row.creationTime)) return
    listed.delete(pid)
    if (pid === process.pid) app.quit()
    else process.kill(pid)
  })
  ipcMain.handle('openDevtools', (event, id: number) => {
    if (!owner(event) || !Number.isSafeInteger(id) || id <= 0) return
    const contents = webContents.fromId(id)
    if (!contents || contents.isDestroyed()) return
    const row = listed.get(contents.getOSProcessId())
    if (row?.webContentsId !== id) return
    if (app.getAppMetrics().some(metric => metric.pid === row.pid && metric.creationTime === row.creationTime)) {
      contents.openDevTools({ mode: 'detach' })
    }
  })
  ipcMain.handle('debugMainProcess', event => { if (owner(event)) debugMainProcess() })
}

function focus(win: BrowserWindow) {
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

export function showWin() {
  installHandlers()
  if (current && !current.isDestroyed()) {
    if (closing && !closing.defaultPrevented) reopen = true
    else {
      closing = undefined
      reopen = false
      focus(current)
    }
    return
  }
  const win = create({ name: 'process', width: 640, height: 480, minWidth: 640, minHeight: 480 })
  current = win
  listed.clear()
  closing = undefined
  reopen = false
  const cancelled = () => {
    if (current !== win || win.isDestroyed()) return
    closing = undefined
    if (reopen) focus(win)
    reopen = false
  }
  win.on('close', event => {
    closing = event
    queueMicrotask(() => { if (closing === event && event.defaultPrevented) cancelled() })
  })
  win.webContents.on('will-prevent-unload', event => {
    queueMicrotask(() => { if (!event.defaultPrevented) cancelled() })
  })
  win.once('closed', () => {
    if (current !== win) return
    const requested = reopen && !closing?.defaultPrevented
    current = undefined
    listed.clear()
    if (requested) showWin()
  })
  loadPage(win, { page: 'process' })
}
