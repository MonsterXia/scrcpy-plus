import { DOMParser, MIME_TYPE } from '@xmldom/xmldom'
import isNumeric from 'licia/isNumeric'
import trim from 'licia/trim'
import convertBin from 'licia/convertBin'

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

export function normalizePort(port: string) {
  port = trim(port)

  if (isNumeric(port)) {
    return `tcp:${port}`
  }

  return port
}
