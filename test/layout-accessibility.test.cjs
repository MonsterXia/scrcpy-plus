// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseLayoutXml, prepareLayoutElements } = load('src/renderer/main/lib/layoutHierarchy.ts')
const { inspectAccessibility } = load('src/renderer/main/lib/layoutAccessibility.ts')

const image = { width: 360, height: 720 }
function page(content, metadata = '') {
  const doc = parseLayoutXml('<hierarchy ' + metadata + '><node class="FrameLayout" bounds="[0,0][360,720]">' +
    content + '</node></hierarchy>')
  prepareLayoutElements(doc)
  return doc
}
const kinds = result => result.findings.map(f => f.kind)
const target = '<node class="android.widget.Button" text="Save" bounds="[10,20][105,116]"/>'

test('Android measures each axis using root DPI, with a manual override and no assumed density', () => {
  const doc = page(target, 'densityDpi="320"')
  const result = inspectAccessibility(doc, image, 'android')
  assert.deepEqual([result.basis, result.threshold, result.unit, result.scale], ['reported', 48, 'dp', 2])
  assert.deepEqual(kinds(result), ['small'])
  assert.deepEqual(result.findings[0].size, [47.5, 48])
  assert.deepEqual(result.findings[0].box, [10, 20, 95, 96])
  assert.deepEqual(inspectAccessibility(doc, image, 'android', 160),
    { threshold: 48, unit: 'dp', scale: 1, basis: 'manual', findings: [] })
  for (const manual of [0, 39, 1601, 160.5, NaN, Infinity]) {
    const invalid = inspectAccessibility(doc, image, 'android', manual)
    assert.equal(invalid.basis, 'unknown')
    assert.deepEqual(kinds(invalid), ['unknownSize'])
  }
  for (const metadata of ['', 'densityPixels="2"', 'densityDpi="320dpi"', 'densityDpi="0x140"']) {
    const unknown = inspectAccessibility(page(target.replace('/>', ' densityDpi="320"/>'), metadata), image, 'android')
    assert.equal(unknown.scale, undefined)
    assert.equal(unknown.findings[0].size, undefined)
    assert.deepEqual(kinds(unknown), ['unknownSize'])
  }
})

test('HarmonyOS honors densityPixels and checks unrounded logical sizes against 48 vp', () => {
  const doc = page('<Button accessibilityText="Search" bounds="[0,0][126,126]"/>' +
    '<Image clickable="true" description="Menu" bounds="[0,200][126,325]"/>', 'densityPixels="2.625"')
  const result = inspectAccessibility(doc, image, 'harmony')
  assert.deepEqual([result.basis, result.threshold, result.unit, result.scale], ['reported', 48, 'vp', 2.625])
  assert.deepEqual(kinds(result), ['small'])
  assert.deepEqual(result.findings[0].size, [48, 125 / 2.625])
  assert.deepEqual(kinds(inspectAccessibility(doc, image, 'harmony', 2)), [])
  for (const manual of [0.2, 11, Infinity])
    assert.deepEqual(kinds(inspectAccessibility(doc, image, 'harmony', manual)), ['unknownSize', 'unknownSize'])
})

test('explicitly blank names differ from unavailable evidence and device identifiers never count as names', () => {
  const doc = page('<ImageButton content-desc="Menu" bounds="[0,0][60,60]"/>' +
    '<ImageButton text="" content-desc=" " bounds="[0,60][60,120]"/>' +
    '<ImageButton text="" resource-id="org.example:id/save" bounds="[0,120][60,180]"/>' +
    '<ImageView clickable="true" content-desc="" bounds="[0,180][20,200]"/>' +
    '<ImageView bounds="[0,200][12,212]"/><ImageButton clickable="false" bounds="[0,212][12,224]"/>')
  const result = inspectAccessibility(doc, image, 'android', 160)
  assert.deepEqual(kinds(result), ['missingName', 'unknownName', 'small', 'missingName'])
  assert.equal(result.findings[1].element, doc.getElementsByTagName('ImageButton').item(2))
  assert.deepEqual(Object.keys(result.findings[1]).sort(), ['box', 'element', 'kind', 'size'])
  assert.deepEqual(kinds(inspectAccessibility(doc, image, 'android')),
    ['unknownSize', 'unknownSize', 'missingName', 'unknownSize', 'unknownName', 'unknownSize', 'missingName'])
})

test('a nested icon and label belong to one target but an independent action cannot name its parent', () => {
  const doc = page('<LinearLayout clickable="true" bounds="[0,0][120,60]">' +
    '<ImageView bounds="[5,5][20,20]"/><TextView text="Help" bounds="[25,10][80,30]"/></LinearLayout>' +
    '<Button content-desc="" bounds="[0,100][160,200]">' +
    '<ImageButton content-desc="Options" bounds="[10,110][35,135]"/>' +
    '<TextView text="Invisible" visible-to-user="false" bounds="[40,110][100,130]"/></Button>' +
    '<Row enabled="false" bounds="[0,220][60,300]"><Button bounds="[5,230][20,260]"/></Row>' +
    '<EditText password="true" clickable="true" bounds="[0,310][20,340]"/>')
  const result = inspectAccessibility(doc, image, 'android', 160)
  assert.deepEqual(result.findings.map(f => [f.kind, f.element.tagName]), [['missingName', 'Button'], ['small', 'ImageButton']])
})

test('iOS uses WDA screen points without applying display scale or counting a WDA identifier as a label', () => {
  const doc = parseLayoutXml('<Screen screenWidth="360" screenHeight="720">' +
    '<node class="Button" x="10.5" y="0" width="43.99" height="44" text="Accept"/>' +
    '<node class="Button" x="10" y="60" width="44" height="44" description="opaque-id"/>' +
    '<node class="Image" x="10" y="150" width="10" height="10"/></Screen>')
  const result = inspectAccessibility(doc, image, 'ios', 3)
  assert.deepEqual([result.basis, result.threshold, result.unit, result.scale], ['points', 44, 'pt', 1])
  assert.deepEqual(kinds(result), ['small', 'unknownName'])
  assert.deepEqual(result.findings[0].size, [43.99, 44])
})

test('partial targets highlight only visible bounds and keep uncertain size separate from naming', () => {
  const doc = page('<Scroll bounds="[0,0][100,100]"><Button content-desc="" bounds="[0,80][80,160]"/></Scroll>' +
    '<Button text="OK" bounds="[-10,120][30,150]"/><Button text="Done" clipped="true" bounds="[0,200][80,260]"/>')
  const result = inspectAccessibility(doc, image, 'android', 160)
  assert.deepEqual(kinds(result), ['unknownSize', 'missingName', 'unknownSize', 'unknownSize'])
  assert.deepEqual(result.findings[0].box, [0, 80, 80, 20])
  assert.ok(result.findings.every(f => f.size === undefined))
})

test('mismatched captures, partial hierarchies and excessive results cannot produce a partial review', () => {
  for (const [doc, dimensions, issue] of [
    [page(target), { width: 720, height: 360 }, 'mismatch'],
    [page(target, 'incomplete="true"'), image, 'incomplete'],
    [page(target.repeat(201)), image, 'limit'],
  ]) {
    const result = inspectAccessibility(doc, dimensions, 'android')
    assert.equal(result.issue, issue)
    assert.deepEqual(result.findings, [])
  }
})
