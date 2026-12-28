// SPDX-License-Identifier: MIT
import { pathToFileURL } from 'node:url'
import { ipcMain, nativeImage, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { Recognition } from 'common/screenshotOcr'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { recognizeCrop } from './ocrEngine'

const maxBytes = 16 * 1024 * 1024
const header = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

function cropBytes(encoded: string) {
  if (typeof encoded !== 'string' || encoded.length > Math.ceil(maxBytes / 3) * 4) return
  const png = Buffer.from(encoded, 'base64')
  if (png.length < 45 || png.length > maxBytes || !png.subarray(0, header.length).equals(header)) return
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
  if (!width || !height || width > 16384 || height > 16384 || width * height > 12_000_000) return
  // Forward only decoded pixels. In particular, never pass a file list,
  // arbitrary metadata or an encoded path through the OCR input stream.
  const image = nativeImage.createFromBuffer(png)
  const size = image.getSize()
  if (size.width !== width || size.height !== height) return
  const clean = image.toPNG()
  if (clean.length && clean.length <= maxBytes) return clean
}

export function initScreenshotOcr(contents: WebContents) {
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  let active: { id: string; controller: AbortController; done: Promise<Recognition> } | undefined
  let disposed = false
  function check(event: IpcMainInvokeEvent) {
    if (disposed || event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        event.senderFrame?.url !== url) throw Error('Screenshot workspace unavailable')
  }

  ipcMain.handle('screenshot:recognize', async (event, png: string, id: string): Promise<Recognition> => {
    check(event)
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) ||
        (active && !active.controller.signal.aborted)) return { status: 'failed' }
    // A retry owns its cancellation ID immediately, but must not start a
    // second engine while the cancelled child is still closing.
    const previous = active?.done
    const controller = new AbortController()
    async function run(): Promise<Recognition> {
      try {
        if (previous) await previous
        if (controller.signal.aborted) return { status: 'cancelled' }
        check(event)
        const bytes = cropBytes(png)
        if (!bytes) return { status: 'failed' }
        return await recognizeCrop(bytes, controller.signal)
      } catch {
        return { status: 'failed' }
      }
    }
    const done = run()
    active = { id, controller, done }
    const result = await done
    if (active?.controller === controller) active = undefined
    return controller.signal.aborted ? { status: 'cancelled' } : result
  })
  ipcMain.handle('screenshot:cancelRecognition', (event, id: string) => {
    check(event)
    if (active && active.id === id) active.controller.abort()
  })
  const cancel = () => active?.controller.abort()
  contents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  })
  contents.on('render-process-gone', cancel)
  contents.once('destroyed', cancel)
  return async () => {
    disposed = true
    cancel()
    await active?.done
  }
}
