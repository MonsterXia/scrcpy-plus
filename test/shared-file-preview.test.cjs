const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()

test('file preview cancels obsolete reads, shows the text cutoff and revokes PDF blobs', async t => {
  const requests = new Map()
  const revoked = []
  const Preview = load('src/share/renderer/components/FilePreview.tsx', {
    '@scrcpy-plus/ui-image-viewer': class {},
    'share/common/i18n': { t: key => key },
  }, {
    AbortController, TextDecoder,
    URL: {
      createObjectURL(blob) {
        assert.equal(blob.type, 'application/pdf')
        return 'blob:preview-fixture'
      },
      revokeObjectURL(url) { revoked.push(url) },
    },
    fetch(url, { signal }) {
      return new Promise(resolve => requests.set(url, { signal, resolve }))
    },
  }).default
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  t.after(async () => {
    await React.act(async () => root.unmount())
    host.remove()
  })
  async function show(url, mime = 'text/plain') {
    const file = url ? { name: 'sample', mime } : undefined
    await React.act(async () => root.render(React.createElement(Preview, { file, url })))
  }
  async function reply(url, body) {
    await React.act(async () => requests.get(url).resolve(new Response(body)))
  }
  await show('old')
  await show('exact')
  assert.equal(requests.get('old').signal.aborted, true)
  const full = '汉'.repeat(100000)
  await reply('exact', full)
  assert.equal(host.querySelector('pre').textContent, full)
  await reply('old', 'obsolete text')
  assert.equal(host.querySelector('pre').textContent, full)
  await show('overflow')
  await reply('overflow', full + 'X')
  assert.equal(host.querySelector('pre').textContent, full.slice(0, 99997) + '...')
  await show('document', 'application/pdf')
  await reply('document', '%PDF-1.4\nfixture')
  assert.equal(host.querySelector('object').getAttribute('data'), 'blob:preview-fixture')
  await show('invalid', 'application/pdf')
  assert.deepEqual(revoked, ['blob:preview-fixture'])
  await reply('invalid', 'plain text is not a PDF file')
  assert.equal(host.textContent, 'commonErr')
  await show('data', 'application/json')
  assert.equal(host.textContent, 'noPreview')
  assert.equal(requests.has('data'), false)
  await show()
  assert.equal(host.textContent, 'fileNotSelected')
})
