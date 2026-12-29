// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseLayoutXml, prepareLayoutElements } = load('src/renderer/main/lib/layoutHierarchy.ts')
const { pairLayouts, compareItems } = load('src/renderer/main/lib/layoutLocalization.ts')

const phone = { width: 360, height: 720 }
function page(content, metadata = '', platform = 'android', image = phone) {
  const doc = parseLayoutXml('<hierarchy ' + metadata + '><Root bounds="[0,0][' +
    image.width + ',' + image.height + ']">' + content + '</Root></hierarchy>')
  prepareLayoutElements(doc)
  return { doc, platform, image }
}
const save = '<node class="Button" text="保存" resource-id="org.demo:id/save" bounds="[20,40][140,90]"/>'
const unchanged = { wrap: false, position: false, truncation: false, overflow: false, overlap: false }

test('translated text length and equivalent geometry at a different resolution produce no layout change', () => {
  const a = page(save)
  const b = page(save.replace('保存', 'Save preferences').replace('[20,40][140,90]', '[40,80][280,180]'),
    '', 'android', { width: 720, height: 1440 })
  const result = pairLayouts(a, b)
  assert.equal(result.issue, undefined)
  assert.deepEqual([...result.matches], [[0, 0]])
  assert.equal(result.first[0].id, 'org.demo:id/save')
  assert.equal(result.second[0].lines, undefined)
  assert.deepEqual(compareItems(result.first[0], result.second[0], a.image, b.image), unchanged)
})

test('match reordered controls and distinguish English clipping and overlap from Chinese multiline overflow', () => {
  const detail = '<Row bounds="[0,130][330,200]"><Text resource-id="org.demo:id/detail" ' +
    'text="确认收货&#10;地址" bounds="[10,140][320,230]"/></Row>'
  const left = page(save + detail)
  const right = page(detail.replace('确认收货&#10;地址', 'Delivery address').replace('230]', '190]').replace(
    '<Text ', '<Text lineCount="1" ') + save.replace('保存', 'Save changes').replace('<node ', '<node clipped="true" ') +
    '<Text text="Hint" bounds="[120,50][210,80]"/>')
  const { first, second, matches } = pairLayouts(left, right)
  assert.deepEqual([...matches], [[0, 1], [1, 0]])
  assert.deepEqual(compareItems(first[0], second[1], phone, phone),
    { ...unchanged, truncation: true, overlap: true })
  assert.deepEqual(second[2].kinds, ['overlap'])
  assert.deepEqual([first[1].lines, second[0].lines], [2, 1])
  assert.deepEqual(compareItems(first[1], second[0], phone, phone),
    { ...unchanged, wrap: true, position: true, overflow: true })
})

test('explicit clipping survives a shared ellipsis or an existing container overflow', () => {
  const { inspectLayout } = load('src/renderer/main/lib/layoutInspection.ts')
  for (const [control, primary] of [
    [save.replace('保存', '保存…'), 'ellipsis'],
    ['<Row bounds="[0,0][90,120]">' + save + '</Row>', 'overflow'],
  ]) {
    const en = page(control.replace('保存', 'Save').replace('<node ', '<node clipped="true" '))
    const { first, second } = pairLayouts(page(control), en)
    assert.deepEqual(first[0].kinds, [primary])
    assert.deepEqual(second[0].kinds.sort(), [primary, 'truncated'].sort())
    assert.deepEqual(compareItems(first[0], second[0], phone, phone), { ...unchanged, truncation: true })
    assert.deepEqual(inspectLayout(en.doc, phone).findings.map(f => f.kind), [primary])
  }
})

test('manual pairs compare overlap extent and ellipsis without guessing associations from strings', () => {
  const first = page('<Button text="继续" bounds="[0,0][100,50]"/><Image bounds="[85,0][130,40]"/>')
  const second = page('<Button text="Continue…" bounds="[0,0][100,50]"/><Image bounds="[60,0][130,40]"/>')
  const pair = pairLayouts(first, second)
  assert.equal(pair.matches.size, 0)
  assert.deepEqual(compareItems(pair.first[0], pair.second[0], phone, phone),
    { ...unchanged, truncation: true, overlap: true })
})

test('a hard break is observable without a reported line count, while ordinary wrapping stays unknown', () => {
  const pair = pairLayouts(page(save), page(save.replace('保存', 'Save&#10;preferences')))
  const [first] = pair.first, [second] = pair.second
  assert.equal(first.lines, undefined)
  assert.equal(second.lines, 2)
  assert.deepEqual(compareItems(first, second, phone, phone), { ...unchanged, wrap: true })
})

test('ambiguous, masked, malformed or role-changing identifiers require explicit selection', () => {
  for (const content of [
    save + save.replace('text="保存"', 'visible="false"'),
    save + save.replace('text="保存"', 'text="" password="true"'),
    save.replace('Button', 'TextView'), save.replace('org.demo:id/', ''),
  ]) {
    const result = pairLayouts(page(save), page(content))
    assert.equal(result.issue, undefined)
    assert.equal(result.matches.size, 0)
    assert.equal(result.second.length, 1)
  }
  const wrongOwner = page(save, 'package="org.other"')
  assert.equal(pairLayouts(wrongOwner, page(save, 'package="org.other"')).matches.size, 0)
})

test('HarmonyOS uses explicit symbolic keys and blocks automatic matches on conflicting page paths', () => {
  const content = '<Text text="标题" key="heading" bounds="[0,0][150,50]"/>' +
    '<Text text="合计" id="123" accessibilityId="22" bounds="[0,80][150,130]"/>'
  const view = path => page(content, 'bundleName="org.demo" pagePath="' + path + '"', 'harmony')
  assert.deepEqual([...pairLayouts(view('Orders'), view('Orders')).matches], [[0, 0]])
  const conflict = pairLayouts(view('Orders'), view('Account'))
  assert.equal(conflict.issue, undefined)
  assert.ok(conflict.pageConflict)
  assert.equal(conflict.matches.size, 0)
  assert.deepEqual([conflict.first.length, conflict.second.length], [2, 2])
})

test('WDA names cannot match controls and private text stays out of both item lists', () => {
  const content = '<node class="Button" description="confirm" text="OK" bounds="[10,10][110,60]"/>' +
    '<node class="SecureTextField" text="Private" bounds="[10,80][310,140]">' +
    '<Text text="Private" bounds="[15,90][110,120]"/></node>' +
    '<node class="TextArea" text="Private" bounds="[10,150][310,220]"/>' +
    '<node class="StaticText" accessibilityIdentifier="title" text="Title" bounds="[10,300][110,330]"/>'
  const pair = pairLayouts(page(content, '', 'ios'), page(content.replace('OK', '确定'), '', 'ios'))
  assert.deepEqual([...pair.matches], [[1, 1]])
  assert.deepEqual(pair.first.map(i => i.text), ['OK', 'Title'])
  assert.deepEqual(pair.second.map(i => i.text), ['确定', 'Title'])
})

test('orientation, app and hierarchy conflicts never return partial candidates or inferred pairs', () => {
  const source = page(save, 'rotation="0" package="org.demo"')
  for (const [other, issue] of [
    [page(save, 'rotation="2"'), 'orientation'],
    [page(save, '', 'android', { width: 720, height: 360 }), 'orientation'],
    [page(save, 'package="org.different"'), 'app'],
    [page(save.replace('org.demo', 'org.different')), 'app'],
    [page(save, 'truncated="true"'), 'incomplete'],
    [{ ...page(save), image: { width: 390, height: 780 } }, 'mismatch'],
    [page(save.replace('Button', 'EditText')), 'empty'],
    [page(Array.from({ length: 501 }, (_, i) =>
      '<Text text="X" bounds="[0,' + i + '][100,' + (i + 1) + ']"/>').join('')), 'limit'],
  ]) {
    const result = pairLayouts(source, other)
    assert.equal(result.issue, issue)
    assert.deepEqual([result.first.length, result.second.length, result.matches.size], [0, 0, 0])
  }
})
