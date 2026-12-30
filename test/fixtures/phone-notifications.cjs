// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')

const targets = [1, 2, 3].map(n => ({
  platform: 'android', transport: 'usb', key: 'android:phone' + n, androidAttachment: n,
  name: 'Phone ' + n, state: n === 3 ? 'unauthorized' : 'ready',
}))

function simulate(app, audit) {
  const { PhoneNotifications } = require(path.join(app.getAppPath(), 'inbox.cjs'))
  const inbox = new PhoneNotifications(key => targets.find(row => row.key === key),
    (target, hello, signal, send, end) => new Promise(resolve => {
      const n = target.androidAttachment
      assert.equal(target.key, 'android:phone' + n)
      assert.equal(target.pairing, '1234567' + n)
      assert.deepEqual(hello.apps, ['org.example.notes' + n])
      audit.commands.push(['request', n, hello.body])
      send({ type: 'waiting' })
      let ping
      globalThis.inboxEvent = value => {
        if (value.type === 'disconnect') return end()
        if (value.type === 'ready') ping = setInterval(() => send({ type: 'ping' }), 1000)
        send(value)
      }
      signal.addEventListener('abort', () => {
        audit.commands.push(['stop', n])
        clearInterval(ping)
        resolve()
      })
    }))
  return { phoneNotifications: (_, request) => inbox.request(request) }
}

async function drive({ app, page, audit, act, capture, disk, waitFor }) {
  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  const inbox = settings.locator('[data-phone-inbox]')
  const field = name => inbox.locator('[data-inbox-' + name + ']')
  const state = value => inbox.locator('[data-inbox-state="' + value + '"]').waitFor()
  const send = value => app.evaluate((_, data) => globalThis.inboxEvent(data), value)
  const choose = async n => {
    await act(field('device'), 'selectOption', 'android:phone' + n + '/' + n)
    assert.equal(await field('apps').inputValue(), '')
    assert.equal(await field('body').isChecked(), false)
    assert.equal(await inbox.locator('li').count(), 0)
  }
  const select = async (name, value) => {
    const control = settings.getByRole('combobox', { name })
    if (await control.inputValue() !== value) await act(control, 'selectOption', value)
  }
  const dialog = page.getByRole('alertdialog')
  async function request(n, body = false, review = false) {
    const name = 'org.example.notes' + n
    await act(field('apps'), 'fill', name)
    await act(field('pairing'), 'fill', '1234567' + n)
    if (body) await act(field('body'), 'check')
    await (await app.browserWindow(page)).evaluate(win => win.focus())
    await act(field('start'))
    await dialog.getByText(new RegExp('android:phone' + n)).waitFor()
    assert.ok((await dialog.textContent()).includes(name))
    if (review) {
      await dialog.locator('[data-confirm-cancel]:focus').waitFor()
      await page.keyboard.press('Tab')
      await dialog.locator('[data-confirm-accept]:focus').waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.ok(await field('start').evaluate(el => el === document.activeElement))
      assert.deepEqual((await audit()).commands, [])
      await act(field('start'))
      await capture('request-en')
    }
    await act(dialog.locator('[data-confirm-accept]'))
    await state('waiting')
    assert.match(await field('code').textContent(), /^[0-9a-f]{8}$/)
  }
  async function snapshot(name) {
    await inbox.evaluate(node => node.scrollIntoView({ block: 'center' }))
    assert.ok(await inbox.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
    await capture(name)
  }

  // Suppress physical audio. Only count attempts made by this isolated renderer.
  await page.evaluate(() => {
    window.tones = 0
    window.AudioContext = class {
      state = 'running'
      currentTime = 0
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
      createOscillator() { return { frequency: {}, connect: gain => gain, start() { window.tones++ }, stop() {} } }
      close() { this.state = 'closed' }
    }
  })
  await select(/^(Language|语言)$/, 'en-US')
  await select(/^(Theme|主题)$/, 'light')
  await page.locator('[data-workspace][data-theme="light"]').waitFor()
  assert.equal(await field('device').locator('option').count(), 3)
  await choose(1)
  await act(field('apps'), 'fill', '*')
  await inbox.getByRole('alert').waitFor()
  assert.ok(await field('start').isDisabled())
  await request(1, false, true)
  await send({ type: 'ready' })
  await state('active')
  assert.ok(await field('mute').isChecked())
  const post = { type: 'post', app: 'org.example.notes1', id: '11111111-2222-4333-a444-555555555555' }
  await send(post)
  await inbox.getByText('Message text hidden').last().waitFor()
  await inbox.locator('li').waitFor()
  assert.equal(await page.evaluate(() => window.tones), 0)
  await snapshot('hidden-en')
  await act(field('mute'))
  await send(post)
  await waitFor(async () => await page.evaluate(() => window.tones) === 1, 'in-app tone')
  await act(field('mute'), 'check')
  await act(field('pause'))
  await state('paused')
  assert.equal(await inbox.locator('li').count(), 0)
  await request(1)
  await send({ type: 'denied' })
  await state('denied')
  await snapshot('denied-en')
  await request(1)
  await send({ type: 'permission' })
  await state('permission')
  await snapshot('permission-en')

  await select(/^(Language|语言)$/, 'zh-CN')
  await select(/^(Theme|主题)$/, 'dark')
  await page.locator('[data-workspace][data-theme="dark"]').waitFor()
  await choose(2)
  await request(2, true)
  await send({ type: 'ready' })
  await state('active')
  const other = { ...post, app: 'org.example.notes2' }
  await send({ ...other, body: 'fixture-first' })
  await inbox.getByText('fixture-first').waitFor()
  await send({ ...other, body: 'fixture-updated' })
  await inbox.getByText('fixture-updated').waitFor()
  assert.equal(await inbox.locator('li').count(), 1)
  assert.ok(!(await inbox.textContent()).includes('fixture-first'))
  await snapshot('updated-zh')
  await send({ ...other, type: 'remove' })
  await inbox.locator('li').waitFor({ state: 'detached' })
  await send({ ...other, body: 'fixture-sensitive' })
  await inbox.getByText('fixture-sensitive').waitFor()
  await act(inbox.getByRole('button', { name: '隐藏正文并暂停' }))
  await state('paused')
  assert.equal(await field('body').isChecked(), false)
  assert.ok(!(await inbox.textContent()).includes('fixture-sensitive'))
  await snapshot('cleared-zh')
  await request(2, true)
  await send({ type: 'ready' })
  await send({ ...other, body: 'fixture-sensitive' })
  await inbox.getByText('fixture-sensitive').waitFor()
  await choose(1)
  await request(1)
  await send({ type: 'ready' })
  await send(post)
  await inbox.locator('li').waitFor()
  assert.ok(!(await inbox.textContent()).includes('fixture-sensitive'))
  await send({ type: 'disconnect' })
  await state('disconnected')
  assert.equal(await inbox.locator('li').count(), 0)
  await snapshot('disconnected-zh')
  await request(1)
  await send({ type: 'ready' })
  await state('active')
  await act(field('revoke'))
  await state('off')
  assert.equal(await field('apps').inputValue(), '')
  assert.equal(await page.evaluate(() => window.tones), 1)
  await waitFor(async () => (await audit()).commands.length === 14, 'all seven notification sockets closed')
  assert.deepEqual((await audit()).commands, [1, 1, 1, 2, 2, 1, 1].flatMap(n => [['request', n, n === 2], ['stop', n]]))
  for (const key of ['settings', 'main']) {
    assert.doesNotMatch(JSON.stringify(await disk(key)), /fixture-(first|updated|sensitive)|org\.example\.notes|1234567[12]/)
  }
}
module.exports = { targets, simulate, drive }
