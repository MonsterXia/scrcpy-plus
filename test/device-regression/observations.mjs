// SPDX-License-Identifier: MIT
import { DOMParser } from '@xmldom/xmldom'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { check } from './config.mjs'

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle')

// Poll observations only. A write is never the predicate of this loop.
export async function until(read, reason, timeout = 15000, interval = 250) {
  const end = Date.now() + timeout
  do {
    const result = await read()
    if (result) return result
    await delay(interval)
  } while (Date.now() < end)
  check(false, 'Timed out waiting for ' + reason)
}

function xmlLayout(text, size) {
  check(!/<!DOCTYPE|<!ENTITY/i.test(text), 'Unexpected layout declaration')
  const document = new DOMParser().parseFromString(text, 'application/xml')
  const nodes = Array.from(document.getElementsByTagName('*'), item => {
    const get = key => item.getAttribute(key) || ''
    const bounds = get('bounds').match(/-?\d+/g)?.map(Number)
    return { text: get('text') || get('description') || get('content-desc'), bounds }
  }).filter(n => n.bounds?.length === 4)
  // An Android dump may omit navigation/status bars. Use the current wm override
  // when present, never dimensions from another device or the CSS canvas.
  const full = nodes.map(n => n.bounds).filter(([x, y]) => x === 0 && y === 0)
    .sort((a, b) => b[2] * b[3] - a[2] * a[3])[0] ?? nodes[0]?.bounds
  check(full, 'Missing display bounds')
  let [, , width, height] = full
  if (size) {
    const [short, long] = size.slice().sort((a, b) => a - b)
    const [w, h] = width > height ? [long, short] : [short, long]
    check(width <= w && height <= h && width >= w * 0.8 && height >= h * 0.8,
      'Unexpected Android window size')
    width = w
    height = h
  }
  return { nodes, width, height }
}

function iosLayout(text) {
  const { screenWidth, screenHeight, elements } = JSON.parse(text)
  const nodes = elements.filter(e => e.rect).map(({ name, label, rect, type }) => ({
    button: /Button/.test(type),
    text: label || name,
    bounds: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
  }))
  return { nodes, width: screenWidth, height: screenHeight }
}

export function layoutOf(target, bytes, size) {
  const text = bytes.toString('utf8')
  const { nodes, width, height } = target.platform === 'ios' ? iosLayout(text) : xmlLayout(text, size)
  check(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 &&
    nodes.some(n => n.text === target.title), 'Wrong foreground fixture or missing dimensions')
  const label = pattern => nodes.find(n => pattern.test(n.text))?.text
  const count = key => Number(label(new RegExp('^' + key + ' [0-9]+$'))?.split(' ')[1])
  const taps = count('Tap')
  check(Number.isSafeInteger(taps), 'Missing Tap counter')
  return {
    nodes, width, height, taps, label, count, wide: width > height,
    flags: label(/^F[01] C[01] P[01]$/),
  }
}

export function frameOf({ bytes, frameId, sequence, stale, rotation, width, height }) {
  check(frameId && stale === false && Number.isSafeInteger(sequence), 'No fresh presented frame')
  const image = PNG.sync.read(bytes, { checkCRC: true })
  check(width === image.width && height === image.height, 'PNG metadata mismatch')
  const colors = new Set()
  for (let i = 0; i < image.data.length && colors.size < 13; i += 4 * 103) {
    colors.add(image.data.readUInt32BE(i))
  }
  check(colors.size >= 13, 'Blank or incomplete fixture image')
  return { frameId, sequence, rotation, width, height }
}

export function pointFor(ui, frame, name) {
  check(Math.abs((ui.width / ui.height) / (frame.width / frame.height) - 1) < 0.03,
    'Display geometry changed')
  // XCTest reports the UIButton and its nested title label separately.
  const matches = ui.nodes.filter(n => n.text === name && n.button !== false)
  // Harmony can expose the same bounds on both Button and Text.
  check(matches.length === 1 || (matches.length > 1 && matches.every(n =>
    n.button === undefined && String(n.bounds) === String(matches[0].bounds))),
    'Missing or ambiguous fixture control')
  const [x, y, right, bottom] = matches[0].bounds
  check(x >= 0 && y >= 0 && right > x && bottom > y && right <= ui.width && bottom <= ui.height,
    'Fixture control out of bounds')
  const point = {
    x: Math.round(((x + right) / 2) * frame.width / ui.width),
    y: Math.round(((y + bottom) / 2) * frame.height / ui.height),
  }
  check(point.x < frame.width && point.y < frame.height, 'Touch out of bounds')
  return point
}

export function webTargets(rows, count) {
  const expected = ['A', 'B'].slice(0, count)
  return rows.length === count && new Set(rows.map(r => r.id)).size === count &&
    expected.every(letter => rows.some(r => r.id && r.title === 'SPWeb-' + letter + '-726'))
}

export function checkDom({ bytes, truncated }, letter) {
  const html = bytes.toString('utf8')
  const other = letter === 'A' ? 'B' : 'A'
  check(!truncated && html.includes('SPWeb-' + letter + '-726') &&
    html.includes('proof-' + letter + '-726') && html.includes('中文页面 ' + letter) &&
    !html.includes('SPWeb-' + other + '-726') && !html.includes('proof-' + other + '-726'),
    'Wrong, truncated or mixed WebView DOM')
}
