// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import asar from '@electron/asar'

// Fingerprints from the last renderer before replacement (11c9e42).
const retiredAssets = new Set([
  '567c7c0c7a321ca180e010ad880f0f7519f6d351ac2b9665e2ee710e7cfe7778', // default bitmap
  '6aa32ded55e110a95be10080e0c322f2382681cd581c5cbb24f4fd4ce96fbb08', // MiSans
  'e059ade12230a08e439b44466780d540a42b82917cf9b06179bc7cebb5d2b725', // embedded icon WOFF
])
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

export async function verifyRendererArchive(archive) {
  const fallback = await readFile(new URL('../../src/renderer/assets/default-icon.svg', import.meta.url))
  let foundFallback = false
  for (const entry of asar.listPackage(archive)) {
    const nativePath = entry.slice(1)
    const name = nativePath.replaceAll('\\', '/')
    if (!name.startsWith('renderer/') || asar.statFile(archive, nativePath).files) continue
    const bytes = asar.extractFile(archive, nativePath)
    assert.ok(!retiredAssets.has(hash(bytes)), 'Retired asset in ' + name)
    assert.doesNotMatch(name, /MiSans|default-icon[^/]*\.png$|^renderer\/icon\//i)
    if (name.endsWith('.svg') && bytes.equals(fallback)) foundFallback = true
    if (/\.(css|js|html)$/.test(name)) {
      assert.doesNotMatch(bytes.toString(), /scrcpy-harmony-icon|MiSans-Regular|d09GRgABAAAAABv4AAsAAAAANqQ/)
    }
  }
  assert.ok(foundFallback, 'Application fallback SVG missing from renderer')
}

// Run on the installed settings UI in Windows. CDP reports the fonts actually used
// for this node, including fallback runs, whereas getComputedStyle gives a CSS list.
export async function verifyWindowsChineseFont(page) {
  const client = await page.context().newCDPSession(page)
  try {
    await page.evaluate(() => {
      const sample = document.createElement('span')
      sample.id = 'ui-asset-font-sample'
      sample.lang = 'zh-CN'
      sample.textContent = '设置'
      document.body.append(sample)
    })
    await client.send('DOM.enable')
    await client.send('CSS.enable')
    const { root } = await client.send('DOM.getDocument')
    const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#ui-asset-font-sample' })
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
    assert.equal(fonts.reduce((n, font) => n + font.glyphCount, 0), 2)
    assert.ok(fonts.every(font => !font.isCustomFont && !/MiSans|LastResort/i.test(font.familyName)))
    const distinct = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      ctx.font = '32px ' + getComputedStyle(document.getElementById('ui-asset-font-sample')).fontFamily
      function draw(char) {
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.fillText(char, 2, 40)
        return canvas.toDataURL()
      }
      return draw('设') !== draw('置')
    })
    assert.ok(distinct, 'Both Chinese characters rendered as the same glyph')
    console.log('Windows Chinese glyphs:', fonts.map(font => font.familyName).join(', '))
  } finally {
    await page.locator('#ui-asset-font-sample').evaluateAll(nodes => nodes.forEach(node => node.remove()))
    await client.detach()
  }
}
