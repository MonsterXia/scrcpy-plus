import { DOMParser, MIME_TYPE } from '@xmldom/xmldom'
import convertBin from 'licia/convertBin'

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

const domParser = new DOMParser()
export function xmlToDom(str: string) {
  return domParser.parseFromString(str, MIME_TYPE.XML_TEXT)
}
