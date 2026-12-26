// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const targets = [
  ['android', 'Pixel', 360, 720, '#076652'],
  ['harmony', 'Harmony', 640, 360, '#234f95'],
  ['ios', 'iPhone', 390, 844, '#733c91'],
].map(([platform, name, width, height, color]) => ({
  platform, name, width, height, color, key: platform + ':fixture', state: 'ready', transport: 'usb',
}))

// Produce known device pixels in an isolated canvas. No host or mirror screenshot.
function receipt({ width, height, color, name, y }) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')
  c.fillStyle = '#f3f5f8'
  c.fillRect(0, 0, width, height)
  c.fillStyle = color
  c.fillRect(0, 0, width, 96)
  c.font = 'bold 26px sans-serif'
  c.fillStyle = 'white'
  c.fillText('Order #126', 22, 46)
  c.font = '16px sans-serif'
  c.fillText(name, 22, 75)
  c.fillRect(14, 112, width - 28, 140)
  c.fillStyle = '#182031'
  c.font = 'bold 20px sans-serif'
  c.fillText('Ready for pickup', 28, 150)
  c.font = '18px sans-serif'
  c.fillText('Tea × 2', 28, 194)
  c.fillText('Total    $8.00', 28, 228)
  if (y) {
    c.fillStyle = color
    c.fillRect(24, y, width - 48, 64)
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.font = 'bold 20px sans-serif'
    c.fillText('Continue', width / 2, y + 39)
  }
  return canvas.toDataURL().split(',')[1]
}

function simulate(audit) {
  const sessions = new Map(), pending = new Map()
  let layout = 'independent', retry = false
  const { TapGroup } = require(require('node:path').join(require('electron').app.getAppPath(), 'tap.cjs'))
  const taps = require('../../helpers/tap-fixture.cjs')(TapGroup)
  for (const s of taps.screens) s.pixels = taps.order(s.width, s.height, s.y)
  audit.taps = taps.writes
  audit.released = taps.released
  return {
    showSaveDialog(_, { defaultPath }) {
      assert.equal(defaultPath, 'comparison.png')
      const filePath = require('node:path').join(require('electron').app.getAppPath(), defaultPath)
      audit.saves = (audit.saves || 0) + 1
      return { canceled: audit.saves === 1, filePath }
    },
    async syncTap(e, request) {
      assert.equal(layout, 'merged')
      if (request.command === 'choices') return { rows: [], choices: targets.map(t => ({
        key: t.key, name: t.name + ' · ' + t.platform,
      })) }
      if (request.command === 'refresh' && request.mode === 'control') {
        for (const [index, s] of taps.screens.entries()) {
          const target = targets[index], y = [520, 270, 644][index]
          const data = await e.sender.executeJavaScriptInIsolatedWorld(1001, [{
            code: '(' + receipt + ')(' + JSON.stringify({ ...target, y }) + ')',
          }])
          Object.assign(s, { width: target.width, height: target.height, y, pixels: Buffer.from(data, 'base64') })
        }
      }
      if (request.command === 'refresh' && taps.writes.length === 5) {
        taps.screens[1].nodes = [110, 270].map(y => ({ text: 'Continue', y }))
      }
      return taps.service.handle(request)
    },
    getMirrorSessions: () => [...sessions.values()],
    getMirrorLayout: () => layout,
    applyMirrorLayout(_, request) { layout = request.layout },
    showScreencast(_, key) {
      const target = targets.find(t => t.key === key)
      assert.ok(target)
      sessions.set(key, { ...target, deviceKey: key, id: key, state: 'running' })
    },
    async compareMirror(e, { requestId, deviceKey, mirrorId, command }) {
      if (command === 'cancel') {
        pending.get(requestId)?.()
        audit.commands.push(['cancel'])
        return { status: 'cancelled' }
      }
      const target = sessions.get(deviceKey)
      assert.equal(mirrorId, target.id)
      audit.commands.push([layout, deviceKey])
      if (target.platform === 'harmony' && !retry) {
        retry = true
        return { status: 'timeout' }
      }
      if (audit.commands.length > 6) {
        await new Promise(resolve => pending.set(requestId, resolve))
        pending.delete(requestId)
        return { status: 'cancelled' }
      }
      const data = await e.sender.executeJavaScriptInIsolatedWorld(1001, [{
        code: '(' + receipt + ')(' + JSON.stringify(target) + ')',
      }])
      return { status: 'captured', png: Buffer.from(data, 'base64'),
        metadata: { width: target.width, height: target.height, rotation: 0, capturedAt: Date.now(), generation: 1, sequence: 2 } }
    },
  }
}

async function drive({ app, page, audit, act, capture, scratch }) {
  const fs = require('node:fs/promises')
  const file = require('node:path').join(scratch, 'comparison.png')
  async function preview(sheet, count) {
    const img = sheet.getByRole('img')
    await img.waitFor()
    return img.evaluate(async (el, count) => {
      await el.decode()
      if (el.naturalWidth !== count * 832 + 32) throw Error('Unexpected sheet columns')
      const bytes = await (await fetch(el.src)).arrayBuffer()
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    }, count)
  }
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const compare = panel.locator('[data-action="compare"]')
  const dialog = page.getByRole('dialog')
  const [android, harmony, ios] = targets
  const column = t => dialog.locator('[data-comparison="' + t.key + '"]')
  async function settings(locale, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }
  async function open(order) {
    await act(compare)
    const start = dialog.locator('footer [data-tone="primary"]')
    assert.ok(await start.isDisabled())
    for (const target of order) await act(dialog.getByRole('checkbox', { name: new RegExp(target.name) }), 'check')
    await act(start)
    await column(order[0]).waitFor()
    assert.deepEqual(await dialog.locator('[data-comparison]').evaluateAll(rows => rows.map(r => r.dataset.comparison)),
      order.map(t => t.key))
  }
  async function check(t) {
    const img = column(t).getByRole('img', { name: t.name })
    await img.waitFor()
    const info = await img.evaluate(async el => {
      await el.decode()
      const c = document.createElement('canvas').getContext('2d')
      c.drawImage(el, 0, 0)
      return [el.naturalWidth, el.naturalHeight, ...c.getImageData(1, 1, 1, 1).data.slice(0, 3)]
    })
    assert.deepEqual(info, [t.width, t.height, ...Buffer.from(t.color.slice(1), 'hex')])
    assert.match(await column(t).innerText(), /Captured at|采集于/)
  }
  async function close() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await panel.locator('[data-session-row]').count(), 3)
    assert.ok(await compare.evaluate(el => el === document.activeElement))
  }
  await settings('en-US', 'light')
  assert.ok(await compare.isDisabled())
  for (const target of targets) await act(panel.locator('[data-device-row="' + target.key + '"] input'), 'check')
  await act(panel.locator('[data-action="start-selected"]'))
  await open([ios, harmony, android])
  await check(ios)
  await check(android)
  await column(harmony).getByText(/No new frame/).waitFor()
  await capture('partial')
  await act(dialog.getByRole('button', { name: 'Export collage' }))
  const editor = page.getByRole('dialog', { name: 'Export collage' })
  await editor.getByText('Image unavailable').waitFor()
  assert.deepEqual(await editor.getByRole('textbox', { name: 'Display name' }).evaluateAll(els => els.map(e => e.value)),
    ['iOS', 'HarmonyOS', 'Android'])
  await act(editor.getByRole('checkbox').nth(1))
  await act(editor.getByRole('button', { name: 'Preview PNG' }))
  await preview(editor, 2)
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'detached' })
  await fs.access(file).then(() => assert.fail('Unexpected file'), e => assert.equal(e.code, 'ENOENT'))
  const viewport = t => column(t).locator('[data-zoom]')
  await viewport(ios).press('+')
  await viewport(ios).press('ArrowDown')
  assert.equal(await viewport(android).getAttribute('data-zoom'), '1.25')
  assert.equal(await viewport(android).getAttribute('data-y'), '0.58')
  await viewport(ios).press('0')
  assert.equal(await viewport(android).getAttribute('data-y'), '0.5')
  await act(column(harmony).getByRole('button', { name: 'Retry' }))
  await check(harmony)
  assert.deepEqual((await audit()).commands, [ios, harmony, android, harmony].map(t => ['independent', t.key]))
  await capture('three')
  const box = await viewport(ios).boundingBox()
  assert.ok(box.height > 100)
  await page.mouse.move(box.x + 3, box.y + 10)
  await page.mouse.wheel(0, -120)
  await page.waitForTimeout(100)
  assert.equal(await viewport(ios).getAttribute('data-zoom'), '1')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -120)
  await column(android).locator('[data-zoom="1.25"]').waitFor()
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 12, box.y + box.height / 2 - 8)
  await page.mouse.up()
  assert.ok(Number(await viewport(harmony).getAttribute('data-x')) > 0.5)
  await act(dialog.getByRole('checkbox', { name: 'Link zoom and pan' }))
  await viewport(android).press('+')
  assert.equal(await viewport(harmony).getAttribute('data-zoom'), '1.25')
  await capture('independent')
  await act(dialog.getByRole('button', { name: 'Fit to view' }))
  assert.equal(await dialog.locator('[data-zoom="1"]').count(), 3)
  await act(dialog.getByRole('button', { name: 'Overlay two images' }))
  await dialog.getByRole('alert').waitFor()
  await act(dialog.getByRole('combobox', { name: 'Front' }), 'selectOption', '2')
  const opacity = dialog.getByRole('slider')
  for (const [key, value] of [['End', '1'], ['Home', '0']]) {
    await opacity.press(key)
    assert.equal(await dialog.locator('img').last().evaluate(el => el.style.opacity), value)
  }
  await opacity.press('End')
  const front = await dialog.locator('img').last().boundingBox()
  const back = await dialog.locator('img').first().boundingBox()
  assert.ok(back.x > front.x)
  await page.mouse.move((back.x + front.x) / 2, front.y + front.height / 2)
  await page.mouse.wheel(0, -120)
  await dialog.locator('[data-zoom="1.25"]').waitFor()
  await act(dialog.getByRole('button', { name: 'Fit to view' }))
  await opacity.press('PageDown')
  await act(dialog.getByRole('button', { name: 'Swap' }))
  assert.equal(await dialog.locator('img').last().getAttribute('alt'), ios.name)
  await capture('overlay')
  await act(dialog.getByRole('button', { name: 'Exit overlay' }))
  await check(harmony)
  await act(dialog.getByRole('button', { name: 'Export collage' }))
  await act(editor.getByRole('textbox', { name: 'Display name' }).first(), 'fill', '中文长名称与换行演示'.repeat(4))
  await act(editor.getByRole('textbox', { name: 'Note' }).nth(1), 'fill', 'Mixed orientation · pickup')
  await act(editor.getByRole('button', { name: 'Preview PNG' }))
  const original = await preview(editor, 3)
  await capture('mixed-preview')
  await act(editor.getByRole('button', { name: 'Save PNG' }))
  await editor.locator('footer button:enabled').first().waitFor()
  assert.equal((await audit()).saves, 1)
  await assert.rejects(fs.stat(file), { code: 'ENOENT' })
  await act(editor.getByRole('button', { name: 'Back to editing' }))
  await act(editor.getByRole('textbox', { name: 'Note' }).last(), 'fill', 'Reviewed')
  await act(editor.getByRole('button', { name: 'Preview PNG' }))
  const expected = await preview(editor, 3)
  assert.notDeepEqual(expected, original)
  await act(editor.getByRole('button', { name: 'Save PNG' }))
  await editor.waitFor({ state: 'detached' })
  const bytes = await fs.readFile(file)
  assert.deepEqual([...require('node:crypto').createHash('sha256').update(bytes).digest()], expected)
  assert.ok(await app.evaluate(({ nativeImage }, path) => !nativeImage.createFromPath(path).isEmpty(), file))
  await check(harmony)
  await close()
  await settings('zh-CN', 'dark')
  await (await app.browserWindow(page)).evaluate(win => win.setSize(940, 690))
  await act(panel.locator('[data-layout="merged"]'))
  await open([android, ios])
  await check(android)
  await check(ios)
  assert.deepEqual((await audit()).commands.slice(-2), [android, ios].map(t => ['merged', t.key]))
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  await capture('two')
  await act(dialog.getByRole('button', { name: '双图叠加' }))
  await dialog.getByRole('slider').waitFor()
  await capture('overlay-zh')
  await act(dialog.getByRole('button', { name: '退出叠加' }))
  await act(dialog.getByRole('button', { name: '导出拼图' }))
  const sheet = page.getByRole('dialog', { name: '导出拼图' })
  await act(sheet.getByRole('textbox', { name: '显示名称' }).first(), 'fill', '中文长名称'.repeat(8))
  await capture('edit-zh')
  await act(sheet.getByRole('button', { name: '预览 PNG' }))
  await preview(sheet, 2)
  await capture('preview-zh')
  await act(sheet.getByRole('button', { name: '取消' }))
  await sheet.waitFor({ state: 'detached' })
  await close()
  await open([ios, android])
  await dialog.getByText(/正在等待新画面/).first().waitFor()
  await close()
  await page.waitForTimeout(100)
  assert.equal((await audit()).commands.filter(([op]) => op === 'cancel').length, 2)
  await capture('closed')

  const tap = name => dialog.locator('[data-tap="' + name + '"]')
  const enable = async () => {
    await act(panel.locator('[data-action="sync-tap"]'))
    assert.ok(await tap('start').isDisabled())
    for (const s of [harmony, ios]) await act(dialog.locator('[data-follow="' + s.key + '"]'), 'check')
    assert.ok(await tap('start').isDisabled())
    await act(tap('consent'), 'check')
    await capture('taps-setup')
    await act(tap('start'))
  }
  const pick = async () => {
    const img = dialog.locator('img[data-enabled="true"]')
    await img.waitFor()
    await img.evaluate(el => el.decode())
    const box = await img.boundingBox()
    const x = box.x + box.width * .5, y = box.y + box.height * .76
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 26, y + 18, { steps: 4 })
    await page.mouse.up()
    await page.mouse.click(x, y, { button: 'right' })
    assert.equal(await tap('confirm').count(), 0)
    await page.mouse.click(x, y)
    await tap('confirm').waitFor()
  }
  await enable()
  await pick()
  assert.deepEqual((await audit()).taps, [])
  assert.equal(await dialog.locator('[data-tap-status="ready"]').count(), 3)
  assert.equal(await dialog.getByRole('radio', { name: '按控件跟随' }).count(), 1)
  await capture('taps-preview')
  await act(tap('pause'))
  await tap('confirm').waitFor({ state: 'detached' })
  await capture('taps-paused')
  await act(tap('refresh'))
  await pick()
  await act(dialog.locator('[data-leave="' + harmony.key + '"]'))
  await dialog.locator('[data-tap-status="left"]').waitFor()
  assert.deepEqual((await audit()).taps, [])
  await act(tap('confirm'))
  await dialog.locator('[data-tap-status="sent"]').nth(1).waitFor()
  assert.deepEqual((await audit()).taps.map(([key]) => key), [android.key, ios.key])
  await capture('taps-result')
  await act(tap('stop'))
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual((await audit()).released.sort(), targets.map(t => t.key).sort())
  await settings('en-US', 'light')
  await act(panel.locator('[data-action="sync-tap"]'))
  assert.ok(await tap('start').isDisabled())
  await capture('taps-off')
  for (const s of [harmony, ios]) await act(dialog.locator('[data-follow="' + s.key + '"]'), 'check')
  await act(tap('consent'), 'check')
  await act(tap('start'))
  await pick()
  assert.ok(await tap('display').isChecked())
  await act(tap('control'), 'check')
  await tap('confirm').waitFor({ state: 'detached' })
  await pick()
  assert.ok(await tap('control').isChecked())
  assert.equal(await dialog.getByText('Continue · Button').count(), 3)
  const centers = [[android.key, 180, 552], [harmony.key, 320, 302], [ios.key, 195, 676]]
  for (const [, x, y] of centers) assert.ok((await dialog.innerText()).includes(x + ', ' + y))
  assert.equal((await audit()).taps.length, 2)
  await capture('taps-controls')
  await act(tap('confirm'))
  await dialog.locator('[data-tap-status="sent"]').nth(2).waitFor()
  assert.deepEqual((await audit()).taps.slice(2), centers)
  await act(tap('refresh'))
  await pick()
  await dialog.getByText('Duplicate name or overlapping controls').waitFor()
  assert.equal(await dialog.getByText('Continue · Button').count(), 2)
  await capture('taps-duplicate')
  await act(tap('stop'))
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await audit()).taps.length, 5)
  assert.equal((await audit()).released.length, 6)
}

module.exports = { targets, simulate, drive }
