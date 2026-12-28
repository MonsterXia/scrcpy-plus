// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { projectLayout } = load('src/automation/projectLayout.ts')
const { phoneControlLayout } = load('src/automation/phoneLayout.ts')

const app = 'org.example.orders'
const resource = key => ({ resourceId: app + ':id/' + key })
const orders = { label: 'Orders', role: 'Link' }
const title = '<Link text="Orders" bounds="[0,0][100,40]"/>'
const xml = (body, width = 400, height = 800, rotation = ' rotation="0"') => ({
  artifact: { width, height, mimeType: 'application/xml' },
  bytes: Buffer.from('<hierarchy' + rotation + '>' + body + '</hierarchy>'),
})
const ios = (elements, size = {}) => ({
  artifact: { mimeType: 'application/json' },
  bytes: Buffer.from(JSON.stringify({ screenWidth: 390, screenHeight: 844, ...size, elements })),
})
const appleTitle = { type: 'XCUIElementTypeLink', label: 'Orders', rect: { x: 0, y: 0, width: 100, height: 40 } }
const appleButton = { type: 'XCUIElementTypeButton', label: 'Continue', rect: { x: 95, y: 611, width: 200, height: 44 } }
const button = '<Button text="Pay" bounds="[100,180][300,220]"/>'
const androidButton = '<node class="android.widget.Button" package="org.example.orders" ' +
  'resource-id="org.example.orders:id/confirm" clickable="true" enabled="true" text="Pay" bounds="[100,180][300,220]"/>'

function page(platform, data, confirm, anchor = orders) {
  return projectLayout(platform, app, new Map([
    ['orders', anchor], ['confirm', confirm], ['cancel', { label: 'Cancel' }], ['cash', undefined],
  ]), 'orders', data, platform + ':serial-123')
}

test('one orders page across three display sizes distinguishes aliases, movement, absence and unmapped controls', () => {
  const android = page('android', xml(title + androidButton), resource('confirm'))
  const harmony = page('harmony', xml(title +
    '<Button text="确认" bounds="[300,460][700,540]"/><Link text="确认" bounds="[0,60][180,100]"/>',
  1000, 2000), { label: '确认', role: 'Button' })
  const iphone = page('ios', ios([appleTitle, appleButton]), { role: 'Button' })
  for (const sample of [android, harmony, iphone]) {
    assert.equal(sample.orientation, 'portrait')
    assert.deepEqual(sample.cells.cancel, { status: 'missing' })
    assert.deepEqual(sample.cells.cash, { status: 'verify', reason: 'unmapped' })
  }
  assert.deepEqual(android.cells.confirm, { status: 'found', label: 'Pay', x: 0.5, y: 0.25 })
  assert.deepEqual(harmony.cells.confirm, { status: 'found', label: '确认', x: 0.5, y: 0.25 })
  assert.deepEqual(iphone.cells.confirm, { status: 'found', label: 'Continue', x: 0.5, y: 0.75 })
})

test('Android reads several exact resource IDs at once, with the oriented display and original tap lookup intact', () => {
  const header = androidButton.replace('confirm', 'orders').replace('Pay', 'Orders')
    .replace('[100,180][300,220]', '[0,0][100,40]')
  const data = xml(header + androidButton, 400, 800, ' rotation="3"')
  const result = page('android', data, resource('confirm'), resource('orders'))
  assert.equal(result.orientation, 'landscape')
  assert.deepEqual(result.cells.confirm, { status: 'found', label: 'Pay', x: 0.25, y: 0.5 })
  const { android } = phoneControlLayout('android', data, resource('confirm').resourceId)
  assert.equal(android.target.label, 'Pay')
  assert.match(android.fingerprint, /^[a-f0-9]{64}$/)
  assert.equal(phoneControlLayout('android', data).android, undefined)
})

test('a mismatched app, wrong package, disabled target or duplicate ID cannot prove presence or absence', () => {
  const find = (nodes, selector = resource('confirm')) => page('android', xml(title + nodes), selector).cells.confirm
  assert.equal(find(androidButton, { resourceId: 'org.other:id/confirm' }).status, 'verify')
  assert.equal(find(androidButton.replace('package="org.example.orders"', 'package="org.other"')).status, 'verify')
  for (const flag of ['enabled', 'clickable'])
    assert.equal(find(androidButton.replace(flag + '="true"', flag + '="false"')).status, 'verify')
  assert.deepEqual(find(androidButton + androidButton.replace('<node', '<node visible="false"')),
    { status: 'verify', reason: 'ambiguous' })
  assert.deepEqual(find(androidButton + '<Button text="Pay" visible="false"/>'),
    { status: 'verify', reason: 'ambiguous' })
  assert.deepEqual(find(androidButton.replace('resource-id', 'id')), { status: 'missing' })
  assert.deepEqual(find(androidButton.replace(':id/confirm', ':id/confirmed')), { status: 'missing' })
})

test('a missing, disabled, ambiguous or unmapped page landmark leaves the whole page unverified', () => {
  const read = (body, anchor) => page('harmony', xml(body), { label: 'Pay' }, anchor)
  for (const result of [
    read(button), read(button + title.replace('<Link', '<Link enabled="false"')),
    read(button + title + title), read(button + title, null),
  ]) {
    assert.equal(result.orientation, undefined)
    assert.ok(Object.values(result.cells).every(cell => cell.status === 'verify'))
    assert.doesNotMatch(JSON.stringify(result), /Pay/)
  }
})

test('hidden, co-located and disabled matches plus overlapping or static controls need verification', () => {
  const read = (nodes, selector = { label: 'Pay' }) => page('harmony', xml(title + nodes), selector).cells.confirm
  for (const nodes of [
    button + button, button + '<Button visible="false"><Text text="Pay"/></Button>',
    button + '<Button enabled="false" text="Pay" bounds="[0,240][100,270]"/>',
    button + '<Link text="Help" bounds="[180,180][220,220]"/>',
    button.replace('<Button', '<Button enabled="false"'), button.replace('<Button', '<Button visible="false"'),
    button.replace('<Button', '<Text'),
  ]) assert.equal(read(nodes).status, 'verify')
  assert.equal(read(button.replace('<Button', '<Text'), { role: 'Text' }).status, 'verify')
  assert.deepEqual(read(button + button.replace('Pay', 'Retry').replace('180', '240').replace('220', '280'),
    { role: 'Button' }), { status: 'verify', reason: 'ambiguous' })
})

test('truncated hierarchies, bad display geometry and unreadable data never report missing controls', () => {
  const truncated = xml(title)
  truncated.artifact.truncated = true
  for (const [platform, result] of [
    ['harmony', truncated], ['harmony', xml(title + button.replace('Pay', 'x'.repeat(121)))],
    ['android', xml(title, 400, 800, ' rotation="0" truncated="true"')],
    ['harmony', xml(title + Array.from({ length: 80 }, (_, i) =>
      '<Button text="B' + i + '" bounds="[0,' + (50 + i) + '][50,' + (51 + i) + ']"/>').join(''))],
    ['harmony', xml(title + button.replace('[300,220]', '[401,220]'))],
    ['android', xml(title, 400, 800, '')], ['android', xml(title, 400, 400)],
    ['android', xml(title, 400, 800, ' rotation="9"')], ['android', xml(title + '<unclosed>')],
    ['ios', ios([appleTitle], { screenHeight: null })], ['ios', ios([appleTitle, { ...appleButton, depth: 2 }])],
    ['ios', ios([appleTitle, { ...appleButton, availabilityUnknown: true }])],
    ['ios', new Error('private error')], ['harmony', null],
  ]) {
    const sample = page(platform, result, { label: 'Pay' })
    assert.equal(sample.orientation, undefined)
    assert.ok(Object.values(sample.cells).every(cell => cell.status === 'verify'))
    assert.doesNotMatch(JSON.stringify(sample), /private error/)
  }
})

test('subtree truncation survives XML and WDA conversion and cannot prove absence', () => {
  const { parseIosLayout } = load('src/main/lib/devices/ios-layout.ts')
  for (const [platform, result] of [
    ['android', xml(title + '<node truncated="true"/>')],
    ['harmony', xml(title + '<Group truncated="1"/>')],
    ['ios', ios([appleTitle, { type: 'Group', truncated: true }])],
    ['ios', ios(parseIosLayout({ type: 'Application', children: [appleTitle, { type: 'Group', truncated: true }] }))],
    ['ios', ios(parseIosLayout({ type: 'Application', children: [appleTitle, { type: 'Group', name: 'X'.repeat(513) }] }))],
    ['ios', ios(parseIosLayout({ type: 'Application', children: [appleTitle, { ...appleButton, label: { text: 'Pay' } }] }))],
  ]) {
    const sample = page(platform, result, { label: 'Pay' })
    assert.equal(sample.cells.confirm.status, 'verify', platform)
    assert.equal(sample.cells.cancel.status, 'verify', platform)
  }
})

test('a label echoing a later line in an input is not exposed', () => {
  const { toHierarchyXml } = load('src/main/lib/hdc/layoutXml.ts')
  const converted = toHierarchyXml({ attributes: { type: 'Page' }, children: [
    { attributes: { type: 'Link', text: 'Orders', bounds: '[0,0][100,40]' } },
    { attributes: { type: 'Button', text: 'Send SECRET', bounds: '[100,180][300,220]' } },
    { attributes: { type: 'TextArea', editable: true, text: 'BEGIN TEXT\r\nSECRET', bounds: '[0,240][120,260]' } },
  ] })
  const harmony = page('harmony', xml(converted), { role: 'Button' })
  const result = page('android', xml(title + button.replace('Pay', 'Send SECRET') +
    '<EditText editable="true" text="BEGIN TEXT&#10;SECRET" bounds="[0,240][120,260]"/>'), { role: 'Button' })
  const apple = page('ios', ios([appleTitle, { ...appleButton, label: 'Send SECRET' }, {
    type: 'TextField', label: 'BEGIN TEXT\nSECRET', rect: { x: 0, y: 100, width: 100, height: 50 },
  }]), { role: 'Button' })
  for (const sample of [result, apple, harmony]) {
    assert.equal(sample.cells.confirm.status, 'verify')
    assert.doesNotMatch(JSON.stringify(sample), /SECRET/)
  }
})

test('no raw device identifiers, input data, hidden text or synthetic names in the comparison', () => {
  for (const data of [
    androidButton.replace('Pay', 'Save SERIAL-123'), androidButton.replace('Pay', 'Save&#x202E;private'),
    androidButton.replace('text="Pay"', 'password="true" text="private"'),
    androidButton.replace('text="Pay"', 'editable="true" text="private"'),
    androidButton.replace('/>', '><EditText text="private" bounds="[120,190][150,210]"/></node>'),
    androidButton.replace('Pay', 'Send PRIVATE') +
      '<EditText text="private" bounds="[0,240][120,260]"/>',
  ]) {
    const result = page('android', xml(title + data), resource('confirm'))
    assert.equal(result.cells.confirm.status, 'verify')
    assert.doesNotMatch(JSON.stringify(result), /private|serial|org\.example/i)
  }
  const sensitive = { ...appleButton, label: 'private', type: 'XCUIElementTypeSecureTextField' }
  const field = page('ios', ios([appleTitle, sensitive]), { role: 'SecureTextField' })
  assert.deepEqual(field.cells.confirm, { status: 'verify', reason: 'unsafe' })
  const masked = page('ios', ios([appleTitle, sensitive]), { label: 'private' })
  assert.deepEqual(masked.cells.confirm, { status: 'verify', reason: 'unsafe' })
  const unnamed = page('ios', ios([appleTitle, { ...appleButton, label: '', name: 'private' }]), { role: 'Button' })
  assert.deepEqual(unnamed.cells.confirm, { status: 'found', x: 0.5, y: 0.75 })
  assert.doesNotMatch(JSON.stringify(unnamed), /private|serial|org\.example/i)
})
