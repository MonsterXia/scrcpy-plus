import type { DeviceOperationContext } from '../../common/automation/deviceContext'
import { checkContext, MAX_IMAGE_BYTES, UnconfirmedProcessCleanup } from '../../common/automation/protocol'
import {
  IpcInputKey,
  IpcScreencap,
  ITarget,
} from 'common/types'
import { handleEvent, resolveResources } from 'share/main/lib/util'
import Hdc, { Client } from 'hdckit'
import log from 'share/common/log'
import startWith from 'licia/startWith'
import trim from 'licia/trim'
import os from 'node:os'
import process from 'node:process'
import { parseTargetParameters } from './hdc/parameters'
import { detectServerPort, type DeviceClient } from './hdc/serverPort'
import { runFiniteShell } from './hdc/finiteShell'
import { runHostCommand } from './hdc/hostCommand'
import * as shellHdc from './hdc/shell'
import * as base from './hdc/base'
import * as bundle from './hdc/bundle'
import * as port from './hdc/port'
import * as webview from './hdc/webview'
import * as uitest from './hdc/uitest'
import * as hilog from './hdc/hilog'
import fs from 'fs-extra'
import path from 'node:path'
import isWindows from 'licia/isWindows'
import isStrBlank from 'licia/isStrBlank'
import { getSettingsStore } from './store'
import { app } from 'electron'
import * as window from 'share/main/lib/window'
import isMac from 'licia/isMac'
import childProcess from 'node:child_process'
import Emitter from 'licia/Emitter'

export const deviceEvents = new Emitter()

const logger = log('hdc')

const explicitPort = process.env.OHOS_HDC_SERVER_PORT
const configuredPort = parseInt(explicitPort || '8710', 10)
const defaultPort = Number.isNaN(configuredPort) ? 8710 : configuredPort
if (defaultPort < 1 || defaultPort > 65535) throw new RangeError('Invalid OHOS_HDC_SERVER_PORT')
let endpoint = { host: '127.0.0.1', port: defaultPort }
// Conservative budget for this small read only; not yet calibrated on devices.
const MEMORY_TIMEOUT_MS = 10_000
// Allow more headroom for RenderService work; still pending device calibration.
const SCREEN_TIMEOUT_MS = 15_000
// Separate conservative budgets for metadata reads, pending device calibration.
const PARAMETERS_TIMEOUT_MS = 10_000
const DEVICE_INFO_TIMEOUT_MS = 15_000
const KERNEL_TIMEOUT_MS = 10_000

const settingsStore = getSettingsStore()

let client: Client
let tracker: Awaited<ReturnType<Client['trackTargets']>> | undefined
let tracking: Client | undefined
let resolving: Promise<void> | undefined

function track(current: Client) {
  if (tracking === current) return
  tracking = current
  void current.trackTargets().then(next => {
    if (tracking !== current) { next.end(); return }
    tracker = next
    const changed = (event: string, key: string) => {
      if (tracking !== current) return
      deviceEvents.emit(event, key)
      setTimeout(() => window.sendTo('main', 'changeTarget'), 2000)
    }
    next.on('add', (key: string) => changed('add', key))
    next.on('remove', (key: string) => changed('remove', key))
    next.on('error', () => {
      if (tracking === current) { tracker = undefined; tracking = undefined }
      next.end()
    })
  }).catch(() => { if (tracking === current) tracking = undefined })
}

async function refreshConnection() {
  if (!explicitPort) {
    const port = await detectServerPort() ?? defaultPort
    if (port !== endpoint.port) {
      tracking = undefined
      tracker?.end()
      tracker = undefined
      deviceEvents.emit('targets', [])
      deviceEvents.emit('serverChanged', port)
      endpoint = { ...endpoint, port }
      client = Hdc.createClient({ ...endpoint, bin: client.options.bin })
    }
  }
  track(client)
}

function ensureConnection() {
  return resolving ??= refreshConnection().finally(() => { resolving = undefined })
}

export const getTargets = async function (includeUnavailable = false): Promise<ITarget[]> {
  await ensureConnection()
  const targetEndpoint = endpoint
  let connectKeys: string[]
  try {
    connectKeys = await client.listTargets()
    deviceEvents.emit('targets', connectKeys)
  } catch (error) {
    logger.error('Failed to list HDC targets', error)
    throw new Error('Failed to list HDC targets')
  }

  if (connectKeys.length === 0) {
    logger.info('No HDC targets connected')
    return []
  }

  const results = await Promise.all(
    connectKeys.map(async (connectKey): Promise<ITarget | null> => {
      try {
        const parameters = parseTargetParameters(
          await runFiniteShell(connectKey, 'param get', {
            ...targetEndpoint,
            timeoutMs: PARAMETERS_TIMEOUT_MS,
          })
        )
        const softwareVersion = parameters['const.product.software.version']
        // Accept bare versions and product prefixes; a build suffix is optional.
        const ohosVersion =
          parameterString(softwareVersion).match(
            /(?:^|\s)(\d+(?:\.\d+)+)(?=\s|\(|$)/
          )?.[1] || ''
        if (!ohosVersion) {
          logger.warn(
            'Missing or unrecognized software version',
            connectKey,
            softwareVersion
          )
        }

        return {
          name: parameterString(parameters['const.product.name']) || connectKey,
          model: parameterString(parameters['const.product.model']) || undefined,
          brand: parameterString(parameters['const.product.brand']) || undefined,
          key: connectKey,
          ohosVersion,
          sdkVersion: parameterString(parameters['const.ohos.apiversion']),
        }
      } catch (error) {
        logger.warn('Failed to read HDC target parameters', connectKey, error)
        return includeUnavailable ? { key: connectKey, name: connectKey, ohosVersion: '', sdkVersion: '', state: 'unavailable' as const } : null
      }
    })
  )
  const targets = results.filter((target): target is ITarget => target !== null)
  if (targets.length === 0) {
    logger.warn('No HDC target parameters could be read', connectKeys.length)
    throw new Error('No HDC target parameters could be read')
  }
  return targets
}

function parameterString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readDeviceShell(key: string, command: string, timeoutMs: number, context?: DeviceOperationContext) {
  if (context) {
    if (context.deviceKey !== key) throw new Error('Device context mismatch')
    return context.shell(command)
  }
  return runFiniteShell(key, command, { ...endpoint, timeoutMs })
}
export function automationHostEndpoint() { return { bin: client.options.bin || 'hdc', ...endpoint } }
export function automationShell(key: string, command: string, context: { deadline: number; signal: AbortSignal }) {
  return runFiniteShell(key, command, { ...endpoint, timeoutMs: Math.max(1,context.deadline-Date.now()), signal: context.signal })
}
export const getOverview = async function (connectKey: string, context?: DeviceOperationContext) {
  // Service startup remains owned by initialization/enumeration. An unavailable
  // server rejects this request; never fall back to unbounded shell here.
  const parameters = parseTargetParameters(
    await readDeviceShell(connectKey, 'param get', PARAMETERS_TIMEOUT_MS, context)
  )
  const deviceInfo = await readOverviewInfo(
    connectKey,
    'SP_daemon -deviceinfo',
    DEVICE_INFO_TIMEOUT_MS, context
  )
  const kernelVersion = await readOverviewInfo(
    connectKey,
    'uname -a',
    KERNEL_TIMEOUT_MS, context
  )

  return {
    name: parameters['const.product.name'],
    brand: parameters['const.product.brand'],
    model: parameters['const.product.model'],
    abi: parameters['const.product.cpu.abilist'],
    serialNum: getPropValue('sn', deviceInfo),
    kernelVersion: kernelVersion.slice(0, kernelVersion.indexOf('#')),
    processor: getPropValue('deviceTypeName', deviceInfo),
    ...(await getMemory(connectKey, context)),
    ...(await getScreen(connectKey, context)),
  }
}

async function readOverviewInfo(
  connectKey: string,
  command: string,
  timeoutMs: number,
  context?: DeviceOperationContext
) {
  const output = await readDeviceShell(connectKey, command, timeoutMs, context)
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) {
    throw new Error('HDC device information command failed')
  }
  return trim(output)
}

async function getScreen(connectKey: string, context?: DeviceOperationContext) {
  const screen = await readDeviceShell(connectKey, 'hidumper -s RenderService -a screen', SCREEN_TIMEOUT_MS, context)
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(screen)) {
    throw new Error('HDC screen command failed')
  }

  let physicalResolution = ''
  let physicalResolutionMatch = screen.match(
    /physical screen resolution: ((\d+)x(\d+))/
  )
  if (!physicalResolutionMatch) {
    // For OpenHarmony 6.x
    physicalResolutionMatch = screen.match(/physical resolution=((\d+)x(\d+))/)
  }
  if (physicalResolutionMatch) {
    physicalResolution = physicalResolutionMatch[1]
  }

  return {
    physicalResolution,
  }
}

async function getMemory(connectKey: string, context?: DeviceOperationContext) {
  // Do not fall back to unbounded shell or retry a failed memory request here.
  const memInfo = await readDeviceShell(connectKey, 'cat /proc/meminfo', MEMORY_TIMEOUT_MS, context)
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(memInfo)) {
    throw new Error('HDC memory command failed')
  }
  let memTotal = 0
  let memFree = 0

  const totalMatch = getPropValue('MemTotal', memInfo)
  let freeMatch = getPropValue('MemAvailable', memInfo)
  if (!freeMatch) {
    freeMatch = getPropValue('MemFree', memInfo)
  }
  if (totalMatch && freeMatch) {
    memTotal = parseInt(totalMatch, 10) * 1024
    memFree = parseInt(freeMatch, 10) * 1024
  }

  return {
    memTotal,
    memUsed: memTotal - memFree,
  }
}

function getPropValue(key: string, str: string) {
  const lines = str.split('\n')
  for (let i = 0, len = lines.length; i < len; i++) {
    const line = trim(lines[i])
    if (startWith(line, key)) {
      return trim(line.replace(/.*:/, ''))
    }
  }

  return ''
}

const inputKey: IpcInputKey = async function (connectKey, keyCode) {
  await uitest.inputSystemKey(connectKey, keyCode)
}

const SNAPSHOT_TIMEOUT_MS = 30_000
const SNAPSHOT_CLEANUP_TIMEOUT_MS = 5000

function checkSnapshotOutput(output: string, phase: 'capture' | 'cleanup') {
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) {
    throw new Error(`Snapshot ${phase} failed`)
  }
}

export async function captureDeviceJpeg(connectKey: string, context?: DeviceOperationContext) {
  if (context && context.deviceKey !== connectKey) throw new Error('Device context mismatch')
  const request = context ?? {
    clientId: 'desktop-snapshot',
    signal: new AbortController().signal,
    deadline: Date.now() + SNAPSHOT_TIMEOUT_MS,
  }
  checkContext(request)
  // Hold the route across HDC server changes, including cancellation cleanup.
  const authority = automationHostEndpoint()
  const remote = `/data/local/tmp/scrcpy-plus-${crypto.randomUUID()}.jpeg`
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-plus-snapshot-'))
  const dest = path.join(directory, 'capture.jpeg')
  let dispatched = false
  let transferUnconfirmed = false
  let image: Buffer
  try {
    checkContext(request)
    const output = await runFiniteShell(connectKey, `snapshot_display -i 0 -f ${remote}`, {
      ...authority,
      signal: request.signal,
      timeoutMs: Math.max(1, request.deadline - Date.now()),
      onDispatch: () => { dispatched = true },
    })
    checkSnapshotOutput(output, 'capture')
    checkContext(request)
    const transfer = await runHostCommand(authority, connectKey, ['file', 'recv', remote, dest], request)
    if (!context && !transfer.includes('finish')) throw new Error('Recv file failed')
    checkContext(request)
    if ((await fs.stat(dest)).size > MAX_IMAGE_BYTES) throw new Error('Snapshot exceeds 32 MiB')
    checkContext(request)
    const chunks: Buffer[] = []
    let size = 0
    // The inclusive end allows one extra byte to detect a file that grew after stat.
    for await (const chunk of fs.createReadStream(dest, { end: MAX_IMAGE_BYTES, signal: request.signal })) {
      checkContext(request)
      size += chunk.length
      if (size > MAX_IMAGE_BYTES) throw new Error('Snapshot exceeds 32 MiB')
      chunks.push(chunk)
    }
    checkContext(request)
    image = Buffer.concat(chunks, size)
    if (image[0] !== 0xff || image[1] !== 0xd8 || image.at(-2) !== 0xff || image.at(-1) !== 0xd9)
      throw new Error('Device returned an incomplete JPEG')
  } catch (error) {
    if (error instanceof UnconfirmedProcessCleanup) {
      transferUnconfirmed = true
      logger.warn('Snapshot staging retained because the host transfer may still be running')
      throw error
    }
    checkContext(request)
    throw error
  } finally {
    if (!transferUnconfirmed) {
      await Promise.all([
        fs.remove(directory).catch(() => logger.warn('Failed to remove local snapshot staging directory')),
        dispatched && runFiniteShell(connectKey, `rm -f ${remote}`, { ...authority, timeoutMs: SNAPSHOT_CLEANUP_TIMEOUT_MS })
          .then(output => checkSnapshotOutput(output, 'cleanup'))
          .catch(() => logger.warn('Failed to remove remote snapshot staging file')),
      ])
    }
  }
  if (context) checkContext(context)
  return image
}
const screencap: IpcScreencap = async key => (await captureDeviceJpeg(key)).toString('base64')

async function openHdcCli() {
  let cwd = resolveResources('hdc')
  const hdcPath = settingsStore.get('hdcPath')
  if (!isStrBlank(hdcPath) && fs.existsSync(hdcPath)) {
    cwd = path.dirname(hdcPath)
  }

  if (isMac) {
    const child = childProcess.spawn('open', ['-a', 'Terminal', cwd], {
      stdio: 'ignore',
    })
    child.unref()
  } else {
    const child = childProcess.exec('start cmd', {
      cwd,
    })
    child.unref()
  }
}

export async function init() {
  logger.info('init')

  let bin = isWindows
    ? resolveResources('hdc/hdc.exe')
    : resolveResources('hdc/hdc')
  const hdcPath = settingsStore.get('hdcPath')
  if (hdcPath === 'hdc' || (!isStrBlank(hdcPath) && fs.existsSync(hdcPath))) {
    bin = hdcPath
  }

  app.on('before-quit', async (event) => {
    if (event.defaultPrevented) return // preparation cleanup runs before HDC shutdown
    if (endpoint.port === defaultPort && settingsStore.get('killHdcWhenExit')) {
      logger.info('kill hdc')
      await client.kill()
    }
  })

  client = Hdc.createClient({
    ...endpoint,
    bin,
  })
  const devices: DeviceClient = {
    get options() { return client.options },
    getTarget: key => client.getTarget(key),
  }
  base.init(devices)
  bundle.init(devices)
  shellHdc.init(devices)
  port.init(devices)
  uitest.init(devices)
  hilog.init(devices)
  webview.init()

  handleEvent('getTargets', getTargets)
  handleEvent('getOverview', getOverview)
  handleEvent('inputKey', inputKey)
  handleEvent('screencap', screencap)
  handleEvent('openHdcCli', openHdcCli)
  await ensureConnection()
}
