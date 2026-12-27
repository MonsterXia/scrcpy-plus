// SPDX-License-Identifier: MIT
import type { ReportPreview } from 'common/problemReport'

export function reportDocument({ text, screenshot }: ReportPreview) {
  if (typeof text !== 'string' || !text || text.length > 4 * 1024 * 1024)
    throw Error('Invalid report text')
  if (screenshot !== undefined && (typeof screenshot !== 'string' ||
    screenshot.length > 64 * 1024 * 1024 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(screenshot)))
    throw Error('Invalid report image')
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Scrcpy Plus</title>
<style>body{margin:2em auto;max-width:52em;padding:0 1em}pre{font:1em/1.6 system-ui;white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}</style>
<pre>${escaped}</pre>${screenshot ? `<img alt="" src="${screenshot}">` : ''}`
}
