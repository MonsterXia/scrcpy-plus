import { mirrorRecording } from '../../automation/mirrorRecording'
import { reportActions } from '../../automation/reportActions'
import { handleMappedKeys, isMappedTouch } from '../../window/mappedKeys'
import { firstMirrorInput, reportSource } from '../../window/screencast'
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { checkContext } from '../../../common/automation/protocol'
import { toHierarchyXml } from './layoutXml'
import type { DeviceClient } from './serverPort'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { IpcGetDisplaySize } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { UiTestDriverPool } from './uitestDriverPool'
import { deviceEvents } from '../hdc'
import { bindMappedCapture, captureInputTarget, gateCaptureInput, hasMappedCaptureTouch, initCaptureIpc, prepareCapture,
  retireCaptureSessions, withCaptureInput, withCaptureTouch } from './captureSessions'
import { sendScreencastInput, sendScreencastSystemKey, validateScreencastInput } from './screencastInput'
import { bindHdcRoute } from './base'
export { cancelCapturePreparation, shutdownCaptures } from './captureSessions'
let client: DeviceClient

let drivers: UiTestDriverPool

export function prepareTarget(connectKey: string, scale: number, valid: () => boolean) {
  const target = drivers.current().bindTarget(connectKey)
  return prepareCapture(
    connectKey,
    scale,
    () => target.isCurrent() && valid(),
    () => target.acquire(true, valid),
    () => target.available(),
  )
}

export async function dumpWindowHierarchy(connectKey: string, context?: DeviceOperationContext) {
  if (context && (context.deviceKey !== connectKey || !context.wait)) {
    throw new Error('Device context mismatch')
  }
  const target = drivers.current().bindTarget(connectKey)
  const read = async () => {
    const valid = () => !context || (!context.signal.aborted && Date.now() < context.deadline)
    const driver = await target.acquire(false, valid).catch(error => {
      if (context) checkContext(context)
      throw error
    })
    if (context) checkContext(context)
    const release = driver.holdControl()
    try {
      const layout = await driver.captureLayout()
      target.assertCurrent()
      return layout
    } finally {
      release()
    }
  }
  const layout = context?.wait ? await context.wait(read) : await read()
  return toHierarchyXml(layout)
}

export const getDisplaySize: IpcGetDisplaySize = async connectKey => {
  const target = drivers.current().bindTarget(connectKey)
  const driver = await target.acquire()
  const release = driver.holdControl()
  try {
    const size = await driver.getDisplaySize()
    target.assertCurrent()
    return size
  } finally {
    release()
  }
}

export function captureInputEndpoint() { return { host: client.options.host, port: client.options.port } }
export function inputSystemKey(key: string, code: number, generation?: number, confirmed?: () => void) {
  const endpoint = client.options
  const route = generation === undefined ? undefined : bindHdcRoute(key, generation)
  return gateCaptureInput(key, undefined, () => {
    route?.assertCurrent()
    if (hasMappedCaptureTouch(key)) throw new Error('A mapped touch is active')
    return mirrorRecording.observe(key, () => sendScreencastSystemKey(key, code, route?.endpoint ?? endpoint, route?.signal),
      (capture, time, layout) => capture.harmonyInput(code, time, layout)).then(() => confirmed?.())
  })
}

function guiConfirmation(event: IpcMainInvokeEvent, report?: () => void, phase?: 'down' | 'move' | 'up' | 'cancel') {
  const operated = firstMirrorInput(event, phase)
  if (!operated) return report
  return () => {
    report?.()
    operated()
  }
}

export function init(c: DeviceClient) {
  client = c
  drivers = new UiTestDriverPool(c)
  // HDC publishes the replacement synchronously after its change notification.
  deviceEvents.on('serverChanged', () => queueMicrotask(() => { drivers.current() }))
  deviceEvents.on('remove', (key: string) => {
    drivers.current().retireTarget(key)
    retireCaptureSessions(key)
  })
  deviceEvents.on('trackerLost', () => {
    drivers.retire()
    retireCaptureSessions()
  })

  handleEvent('dumpWindowHierarchy', dumpWindowHierarchy)
  handleEvent('getDisplaySize', getDisplaySize)
  initCaptureIpc(key => drivers.current().bindTarget(key))
  ipcMain.handle('screencastMappedKeys', async (event, request) => {
    const operated = request?.action === 'up' ? firstMirrorInput(event) : undefined
    const reply = await handleMappedKeys(event, request, display => bindMappedCapture(event, display, reportSource(event).connected))
    if (reply.status === 'released') operated?.()
    return reply
  })
  ipcMain.handle('screencastKey', (event, code: number) => {
    if (isMappedTouch(event.sender)) throw new Error('A mapped touch is active')
    const target = captureInputTarget(event)
    const confirmed = guiConfirmation(event, reportActions.harmonyKey(event.sender, code))
    return inputSystemKey(target.key, code, target.connectionGeneration, confirmed)
  })
  for (const channel of ['touchDown', 'touchMove', 'touchUp'] as const) {
    ipcMain.handle(channel, (event, key, x, y, display) => {
      // A previously queued mouse press may still need its own release.
      // The capture queue checks the actual touch owner before any up.
      if (channel !== 'touchUp' && isMappedTouch(event.sender)) throw new Error('A mapped touch is active')
      if (![x, y].every(value => Number.isInteger(value) && value >= 0 && value <= 16384)) {
        throw new Error('Invalid touch coordinates')
      }
      const phase = display === 'cancel' ? 'cancel' : channel === 'touchDown' ? 'down' : channel === 'touchUp' ? 'up' : 'move'
      const report = reportActions.touch(event.sender, phase, (x + .5) / display?.width, (y + .5) / display?.height)
      const confirmed = guiConfirmation(event, report, phase)
      return mirrorRecording.observe(key, () => withCaptureTouch(event, key, channel, x, y, confirmed),
        (capture, time, layout) => capture.harmonyTouch(channel, x, y, time, display, layout))
    })
  }
  // Input contents must not be recorded by the generic handleEvent logger.
  ipcMain.handle('screencastInput', (event, id, action) => {
    if (isMappedTouch(event.sender)) throw new Error('A mapped touch is active')
    validateScreencastInput(action)
    const confirmed = action.type === 'text' && !action.text
      ? undefined : guiConfirmation(event, reportActions.harmonyInput(event.sender, action))
    return withCaptureInput(event, id, (key, signal) =>
      mirrorRecording.observe(key, () => sendScreencastInput(key, action, client.options, signal),
        (capture, time, layout) => capture.harmonyInput(action, time, layout), action.type === 'text' ? action.text : undefined).then(() => confirmed?.()))
  })
}
