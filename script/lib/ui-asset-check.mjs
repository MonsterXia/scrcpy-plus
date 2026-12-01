// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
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

// The text range includes overflow hidden by the sidebar's ellipsis. Check its
// visible clipping ancestors as well as the viewport before capturing evidence.
function measureLabel(node) {
  const range = document.createRange()
  range.selectNodeContents(node)
  const bounds = range.getBoundingClientRect()
  const clip = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  // The document propagates body overflow to the viewport. Its absolutely
  // positioned app can leave body.clientHeight at zero in a visible window.
  for (let parent = node; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    const rect = parent.getBoundingClientRect()
    if (style.overflowX !== 'visible') {
      clip.left = Math.max(clip.left, rect.left + parent.clientLeft)
      clip.right = Math.min(clip.right, rect.left + parent.clientLeft + parent.clientWidth)
    }
    if (style.overflowY !== 'visible') {
      clip.top = Math.max(clip.top, rect.top + parent.clientTop)
      clip.bottom = Math.min(clip.bottom, rect.top + parent.clientTop + parent.clientHeight)
    }
  }
  const style = getComputedStyle(node)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  ctx.font = '32px ' + style.fontFamily
  const glyphs = Array.from(node.textContent, char => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillText(char, 2, 40)
    return canvas.toDataURL()
  })
  return {
    text: node.textContent, color: style.color, bounds: bounds.toJSON(), clip,
    distinctGlyphs: new Set(glyphs).size,
  }
}

export async function verifyWindowsChineseFont(page, scale, directory) {
  await page.locator('[data-settings] select:has(option[value="zh-CN"])').selectOption('zh-CN')
  const heading = page.getByRole('heading', { level: 1, name: '设置', exact: true })
  await heading.waitFor()
  const client = await page.context().newCDPSession(page)
  try {
    await client.send('DOM.enable')
    await client.send('CSS.enable')
    const { root } = await client.send('DOM.getDocument')
    async function inspect(selector, expected) {
      const node = page.locator(selector)
      const label = await node.evaluate(measureLabel)
      assert.equal(label.text, expected)
      assert.equal(label.distinctGlyphs, Array.from(expected).length)
      const { bounds, clip } = label
      assert.ok(bounds.width > 0 && bounds.height > 0 && bounds.left >= clip.left - 1 &&
        bounds.right <= clip.right + 1 && bounds.top >= clip.top - 1 && bounds.bottom <= clip.bottom + 1,
      'Clipped label: ' + JSON.stringify(label))
      const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
      const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
      assert.equal(fonts.reduce((count, font) => count + font.glyphCount, 0), Array.from(expected).length)
      assert.ok(fonts.every(font => !font.isCustomFont && !/MiSans|LastResort/i.test(font.familyName)))
      return { ...label, fonts }
    }
    if (!directory) {
      const { fonts } = await inspect('[data-settings] h1', '设置')
      console.log('Windows Chinese glyphs:', fonts.map(font => font.familyName).join(', '))
      return
    }

    await mkdir(directory, { recursive: true })
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: devicePixelRatio }))
    assert.equal(viewport.scale, scale)
    const cases = []
    const appearance = page.locator('[data-settings] section:has(select option[value="dark"])')
    for (const theme of ['light', 'dark']) {
      await appearance.locator('select:has(option[value="dark"])').selectOption(theme)
      await page.waitForFunction(theme => document.querySelector('[data-workspace]').dataset.theme === theme, theme)
      const labels = [
        await inspect('[data-navigation="overview"] span:last-child', '概览'),
        await inspect('[data-settings] h1', '设置'),
        await inspect('[data-settings] label:has(select option[value="zh-CN"]) strong', '语言'),
      ]
      const background = await appearance.evaluate(node => getComputedStyle(node).backgroundColor)
      await page.locator('[data-workspace]').screenshot({ path: path.join(directory, scale + '-' + theme + '.png') })
      cases.push({ theme, background, labels })
    }
    assert.notEqual(cases[0].background, cases[1].background)
    assert.notEqual(cases[0].labels[1].color, cases[1].labels[1].color)
    await writeFile(path.join(directory, scale + '.json'), JSON.stringify({
      commit: process.env.GITHUB_SHA, os: os.release(), arch: process.arch, viewport, cases,
    }, null, 2) + '\n')
  } finally {
    await client.detach()
  }
}
