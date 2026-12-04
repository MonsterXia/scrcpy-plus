import convertBin from 'licia/convertBin'

export { parseLayoutXml as xmlToDom } from './layoutHierarchy'
export { normalizePort } from './portEndpoint'
export { toPng } from './screenshotPng'

// Main-window clipboard writes must expose permission/write failures to callers.
export async function writeImageClipboard(
  data: string,
  mime: string,
): Promise<void> {
  await navigator.clipboard.write([
    new ClipboardItem({
      [mime]: new Blob([convertBin(data, 'ArrayBuffer')], { type: mime }),
    }),
  ])
}

export { copyText as copyPanelText } from '../../../share/renderer/lib/clipboard'
