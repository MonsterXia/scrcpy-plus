// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { previewLink, favoriteLink } = load('src/common/appLinks.ts')
const base = 'notes://reader/chapter%202'
const url = base + '?id=private&token=hidden&id=again#another'
const app = 'com.example.reader'
const request = {
  platform: 'android', key: 'android:test', connectionGeneration: 8, androidUserId: '0',
  app, url, marker: 'Heading',
}

test('link preview hides every value and the fragment, favorites whitelist only non-runtime fields', () => {
  assert.deepEqual(previewLink(url), {
    scheme: 'notes', host: 'reader', path: '/chapter%202', parameters: ['id', 'token', 'id'], fragment: true, base,
  })
  assert.deepEqual(favoriteLink('id', ' Chapter ', app, url), { id: 'id', title: 'Chapter', app, base })
  assert.equal(previewLink('https://example.invalid:8443?a=1').host, 'example.invalid:8443')
  assert.deepEqual(previewLink('notes://reader?%0Afoo=private').parameters, ['…'])
  assert.equal(favoriteLink('id', ' ', app, url), undefined)
})

test('reject ambiguous authorities, credentials, unsupported schemes and control characters', () => {
  for (const input of [undefined, 0, {}, 'javascript://reader', 'content://reader', 'file://reader/path', 'data://reader',
    'intent://reader', 'https://user:secret@reader', 'https:///reader', 'notes://user@reader',
    'https://reader\\other', 'notes://reader?x=one two', 'notes://reader\n', 'https://reader/%ZZ',
    'https://reader/abc/%2e%2E/other', 'https://reader/' + 'A'.repeat(4096)]) {
    assert.equal(previewLink(input), undefined)
  }
})

test('only one in-flight request per workspace, reject stale scopes, cancel on close and never relay errors', async () => {
  const handlers = {}
  const signals = []
  const owner = new AbortController()
  load('src/main/lib/devices/appLinks.ts', {
    '../hdc/toolDocument': { registerHarmonyToolHandler: (name, fn) => { handlers[name] = fn } },
    '../hdc/appLinks': {},
    './iosLinks': {},
    './androidLinks': { openAndroidLink: async (value, signal) => {
      signals.push(signal)
      if (value.marker === 'fail') throw Error(value.url)
      await new Promise(resolve => signal.addEventListener('abort', resolve))
      return { receipt: 'unknown', state: 'cancelled' }
    } },
  }).registerAppLinks()
  const open = (id, patch) => handlers.openAppLink(owner, id, { ...request, ...patch })
  for (const patch of [{ key: '' }, { url: 'bad' }, { androidUserId: null }, { connectionGeneration: -1 },
    { marker: ' ' }, { platform: 'invalid' }, { app: 4 }]) assert.equal((await open('a', patch)).receipt, 'unsent')
  const first = open('a')
  assert.equal((await open('b')).receipt, 'unsent')
  handlers.cancelAppLink(owner, 'b')
  assert.equal(signals[0].aborted, false)
  handlers.cancelAppLink(owner, 'a')
  assert.equal((await first).state, 'cancelled')
  assert.deepEqual(await open('c', { marker: 'fail' }), { receipt: 'unknown', state: 'unavailable' })
  const last = open('d')
  owner.abort()
  assert.equal((await last).state, 'cancelled')
  assert.equal((await open('e')).receipt, 'unsent')
  assert.equal(signals.length, 3)
})
