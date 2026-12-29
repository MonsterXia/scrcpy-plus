// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseLayoutXml, prepareLayoutElements } = load('src/renderer/main/lib/layoutHierarchy.ts')
const { inspectLayout, layoutNodes } = load('src/renderer/main/lib/layoutInspection.ts')

const image = { width: 360, height: 720 }
function prepared(xml) {
  const doc = parseLayoutXml(xml)
  prepareLayoutElements(doc)
  return doc
}
const page = content => prepared('<Root bounds="[0,0][360,720]">' + content + '</Root>')

test('Android ellipsis, long text outside its container and intersecting buttons retain exact source elements', () => {
  const doc = prepared('<hierarchy rotation="0"><node class="android.widget.FrameLayout" bounds="[0,0][360,720]">' +
    '<node class="android.widget.TextView" text="Home address…" bounds="[10,10][130,40]"/>' +
    '<node class="android.widget.LinearLayout" bounds="[10,70][180,110]">' +
    '<node class="android.widget.TextView" text="Deliver to another address" bounds="[15,75][275,105]"/></node>' +
    '<node class="android.widget.Button" clickable="true" text="Submit" bounds="[10,150][190,200]"/>' +
    '<node class="android.widget.Button" clickable="true" text="Cancel" bounds="[155,170][320,210]"/>' +
    '</node></hierarchy>')
  const original = doc.toString()
  const { findings, issue } = inspectLayout(doc, image)
  assert.equal(issue, undefined)
  assert.deepEqual(findings.map(f => [f.kind, f.box]), [
    ['ellipsis', [10, 10, 120, 30]], ['overflow', [15, 75, 260, 30]], ['overlap', [155, 170, 35, 30]],
  ])
  const nodes = doc.getElementsByTagName('node')
  assert.equal(findings[1].element, nodes.item(3))
  assert.equal(findings[1].other, nodes.item(2))
  assert.equal(findings[2].element, nodes.item(4))
  assert.equal(findings[2].other, nodes.item(5))
  assert.equal(doc.toString(), original)
})

test('HarmonyOS scroll clipping, intentional stacks and decorations are separate from ordinary control collisions', () => {
  const doc = page('<List scrollable="true" bounds="[0,20][360,120]"><Column bounds="[0,20][360,420]">' +
    '<Text text="边缘" bounds="[10,100][180,160]"/><Text text="已滚出" bounds="[10,140][180,200]"/></Column></List>' +
    '<Button bounds="[10,200][160,260]"><Text text="确认" bounds="[20,210][120,250]"/></Button>' +
    '<Button bounds="[160,200][280,260]"/>' +
    '<Stack bounds="[0,300][360,400]"><Button bounds="[20,310][240,390]"/>' +
    '<Text text="角标" bounds="[200,310][300,355]"/></Stack>' +
    '<Image bounds="[0,500][360,700]"/><Text text="图注" bounds="[20,620][300,660]"/>')
  const { nodes } = layoutNodes(doc, image)
  const edge = nodes.find(n => n.role === 'Text')
  assert.equal(edge.parent.parent.scrollable, true)
  assert.deepEqual(edge.box, [10, 100, 170, 60])
  assert.deepEqual(edge.visible, [10, 100, 170, 20])
  assert.deepEqual(inspectLayout(doc, image).findings.map(f => [f.kind, f.box]), [
    ['scroll', [10, 100, 170, 20]], ['layer', [200, 310, 40, 45]], ['layer', [20, 620, 280, 40]],
  ])
})

test('only explicit clipping, measurement or line constraints suggest truncation, not string length', () => {
  const doc = page('<Text text="换行&#10;超出" maxLines="1" bounds="[0,10][120,60]"/>' +
    '<Text text="Text" singleLine="true" textWidthPx="42" bounds="[10,70][40,100]"/>' +
    '<Text text="Text" clipped="true" bounds="[10,120][50,150]"/>' +
    '<Text text="Please wait..." ellipsize="end" bounds="[20,160][190,190]"/>' +
    '<Text text="An unmeasured string can wrap instead" bounds="[20,200][100,300]"/>')
  assert.deepEqual(inspectLayout(doc, image).findings.map(f => f.kind),
    ['truncated', 'truncated', 'truncated', 'ellipsis'])
})

test('a WDA screen uses its own points, fractional bounds and only visible non-private text', () => {
  const doc = prepared('<Screen screenWidth="360" screenHeight="720">' +
    '<node class="StaticText" x="-2.5" y="30" width="65" height="44.5" text="Hello"/>' +
    '<node class="SecureTextField" x="0" y="0" width="160" height="120">' +
    '<node class="StaticText" x="0" y="10" width="180" height="30" text="Private…"/></node>' +
    '<node visible="false"><node class="Button" x="0" y="20" width="150" height="40"/></node></Screen>')
  const { nodes } = layoutNodes(doc, image)
  assert.equal(nodes.length, 3)
  assert.equal(nodes[2].sensitive, true)
  assert.deepEqual(inspectLayout(doc, image).findings.map(f => [f.kind, f.box]), [
    ['overflow', [0, 30, 62.5, 44.5]],
  ])
  assert.deepEqual(inspectLayout(doc, { width: 1080, height: 2160 }), { issue: 'mismatch', findings: [] })
})

test('wrong dimensions, missing scale, malformed and partial trees never yield a partial review', () => {
  const first = '<Text text="Long…" bounds="[50,20][160,100]"/>'
  for (const doc of [
    prepared('<Root bounds="[0,0][720,360]">' + first + '</Root>'),
    prepared('<Root>' + first + '</Root>'),
    prepared('<Root screenWidth="360" screenHeight="400" bounds="[0,0][360,720]">' + first + '</Root>'),
  ]) assert.deepEqual(inspectLayout(doc, image), { issue: 'mismatch', findings: [] })
  for (const invalid of [
    '<Text bounds="[0,0][oops,100]"/>', '<Button x="0" y="0" width="NaN" height="30"/>',
    '<Text text="No position"/>', '<Row truncated="true"/>', '<Row visible="false"><Text incomplete="1"/></Row>',
  ]) assert.deepEqual(inspectLayout(page(first + invalid), image), { issue: 'incomplete', findings: [] })
})

test('deep trees, dense comparisons and excessive findings stop at a bounded limit', () => {
  for (const body of [
    '<Row>'.repeat(130) + '</Row>'.repeat(130),
    '<Image bounds="[0,0][10,10]"/>'.repeat(330),
    '<Button bounds="[0,0][10,10]"/>'.repeat(25),
  ]) assert.deepEqual(inspectLayout(page(body), image), { issue: 'limit', findings: [] })
})
