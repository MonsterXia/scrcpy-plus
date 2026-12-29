// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function checkMirror({ mirror, page, capture, app }, language) {
  const zh = language === 'zh-CN'
  const host = mirror.locator('[data-tool-window]')
  const surface = host.getByRole('dialog', { name: zh ? '模拟投屏' : 'Simulated mirror' })
  await surface.waitFor()
  const theme = await page.locator('[data-workspace]').first().getAttribute('data-theme')
  assert.equal(theme, zh ? 'dark' : 'light')
  assert.equal(await page.locator('html').getAttribute('lang'), language)
  assert.equal(await host.getAttribute('data-theme'), theme)
  assert.equal(await mirror.locator('html').getAttribute('lang'), language)
  const close = surface.getByRole('button', { name: zh ? '关闭' : 'Close' })
  const button = surface.getByRole('button', { name: zh ? '继续' : 'Continue' })
  const input = surface.getByRole('textbox', { name: zh ? '示例文字' : 'Sample text' })
  await surface.getByText('Pixel fixture', { exact: true }).waitFor()
  assert.equal(await surface.locator('footer > button[data-tone="primary"][data-mirror-touch]').count(), 1)
  const win = await app.browserWindow(mirror)
  if (process.platform !== 'darwin') assert.equal(await win.evaluate(w => w.isMenuBarVisible()), false)
  const bounds = await surface.boundingBox()
  for (const field of [close, button, input]) {
    const box = await field.boundingBox()
    assert.ok(box && box.x >= bounds.x && box.y >= bounds.y &&
      box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= bounds.y + bounds.height)
  }
  const action = await button.boundingBox()
  assert.ok(action.width > bounds.width * .85 && action.height >= 30)
  assert.ok(Math.abs(action.x + action.width / 2 - bounds.x - bounds.width / 2) <= 1)
  assert.ok(await button.evaluate(el => Number.parseFloat(getComputedStyle(el).borderRadius) >= el.offsetHeight / 2))
  assert.ok(await surface.evaluate(el => [el, ...el.children].every(n =>
    n.scrollHeight <= n.clientHeight + 1 && n.scrollWidth <= n.clientWidth + 1)))
  await close.focus()
  for (const field of [input, button, close]) {
    await mirror.keyboard.press('Tab')
    assert.ok(await field.evaluate(el => el === document.activeElement))
  }
  await mirror.keyboard.press('Shift+Tab')
  assert.ok(await button.evaluate(el => el === document.activeElement))
  await capture('mirror-focus-' + language + '-' + theme, { language, theme }, mirror)
  assert.ok(await button.evaluate(el => {
    const style = getComputedStyle(el)
    return el.matches(':focus-visible') && style.outlineStyle === 'solid' &&
      Number.parseFloat(style.outlineWidth) >= 2 && Number.parseFloat(style.outlineOffset) > 0
  }), 'The primary action needs a visible focus ring outside its fill')
  await input.focus()
  await capture('mirror-' + language + '-' + theme, { language, theme }, mirror)
}
