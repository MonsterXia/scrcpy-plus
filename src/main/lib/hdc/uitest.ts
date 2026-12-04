import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { checkContext } from '../../../common/automation/protocol'
import { toHierarchyXml } from './layoutXml'
import type { DeviceClient } from './serverPort'
import { ipcMain } from 'electron'
import type { IpcGetDisplaySize } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { UiTestDriverPool } from './uitestDriverPool'
import { deviceEvents } from '../hdc'
import { gateCaptureInput, initCaptureIpc, prepareCapture, withCaptureInput, withCaptureTouch } from './captureSessions'
import { sendScreencastInput, sendScreencastSystemKey, validateScreencastInput } from './screencastInput'
export { cancelCapturePreparation, shutdownCaptures } from './captureSessions'
let client: DeviceClient

let drivers: UiTestDriverPool

export function prepareTarget(connectKey: string, scale: number, valid: () => boolean) {
  const service = drivers.current()
  return prepareCapture(
    connectKey,
    scale,
    () => service.isCurrent() && valid(),
    key => service.acquire(key, true, valid),
    () => service.available(connectKey),
  )
}

export async function dumpWindowHierarchy(connectKey: string, context?: DeviceOperationContext) {
  if (context && (context.deviceKey !== connectKey || !context.wait)) {
    throw new Error('Device context mismatch')
  }
  const service = drivers.current()
  const read = async () => {
    const valid = () => !context || (!context.signal.aborted && Date.now() < context.deadline)
    const driver = await service.acquire(connectKey, false, valid).catch(error => {
      if (context) checkContext(context)
      throw error
    })
    if (context) checkContext(context)
    const release = driver.holdControl()
    try {
      const layout = await driver.captureLayout()
      service.assertCurrent()
      return layout
    } finally {
      release()
    }
  }
  const layout = context?.wait ? await context.wait(read) : await read()
  return toHierarchyXml(layout)
}

const getDisplaySize: IpcGetDisplaySize = async connectKey => {
  const service = drivers.current()
  const driver = await service.acquire(connectKey)
  const release = driver.holdControl()
  try {
    const size = await driver.getDisplaySize()
    service.assertCurrent()
    return size
  } finally {
    release()
  }
}

export function captureInputEndpoint() { return { host: client.options.host, port: client.options.port } }
export function inputSystemKey(key: string, code: number) {
  const endpoint = client.options
  return gateCaptureInput(key, undefined, () => sendScreencastSystemKey(key, code, endpoint))
}

export function init(c: DeviceClient) {
  client = c
  drivers = new UiTestDriverPool(c)
  // HDC publishes the replacement synchronously after its change notification.
  deviceEvents.on('serverChanged', () => queueMicrotask(() => { drivers.current() }))

  handleEvent('dumpWindowHierarchy', dumpWindowHierarchy)
  handleEvent('getDisplaySize', getDisplaySize)
  initCaptureIpc(key => {
    const service = drivers.current()
    return valid => service.acquire(key, false, valid)
  })
  for (const channel of ['touchDown', 'touchMove', 'touchUp'] as const) {
    ipcMain.handle(channel, (event, key, x, y) => {
      if (![x, y].every(value => Number.isInteger(value) && value >= 0 && value <= 16384)) {
        throw new Error('Invalid touch coordinates')
      }
      return withCaptureTouch(event, key, channel, x, y)
    })
  }
  // Input contents must not be recorded by the generic handleEvent logger.
  ipcMain.handle('screencastInput', (event, id, action) => {
    validateScreencastInput(action)
    return withCaptureInput(event, id, (key, signal) => sendScreencastInput(key, action, client.options, signal))
  })
}
