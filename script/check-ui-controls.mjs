import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { compile } from 'sass'

const root = process.cwd()
const work = path.join(root, '.superpowers', 'ui-controls-check')
await fs.mkdir(work, { recursive: true })
const out = await fs.mkdtemp(path.join(work, 'run-'))
// Playwright and Electron both create temporary profiles and pipes.
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = out
await build({
  entryPoints: ['test/fixtures/ui-controls.tsx'],
  bundle: true, outfile: path.join(out, 'renderer.js'), format: 'iife', platform: 'browser',
  loader: { '.svg': 'dataurl' },
  plugins: [{
    name: 'controls-fixture',
    setup(builder) {
      builder.onResolve({ filter: /^\.\.\/store$/ }, args => {
        if (args.importer.endsWith('Toolbar.tsx')) return { path: 'store', namespace: 'fixture' }
      })
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: "export default {session:{target:{key:'fixture'}}, scale:1}",
      }))
      builder.onLoad({ filter: /\.scss$/ }, args => ({
        contents: compile(args.path, { logger: { warn() {}, debug() {} } }).css,
        loader: args.path.endsWith('.module.scss') ? 'local-css' : 'css',
      }))
    },
  }],
})
await fs.writeFile(path.join(out, 'index.html'),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><main></main><script src="renderer.js"></script>')
await fs.writeFile(path.join(out, 'main.cjs'), `
  const { app, BrowserWindow } = require('electron')
  const path = require('node:path')
  app.setPath('userData', path.join(__dirname, 'profile'))
  app.whenReady().then(() => {
    const window = new BrowserWindow({width: 420, height: 580, show: false})
    window.loadFile(path.join(__dirname, 'index.html'))
  })`)
const env = { ...process.env, TEMP: out, TMP: out }
delete env.ELECTRON_RUN_AS_NODE
const electron = createRequire(import.meta.url)('electron')
const app = await _electron.launch({ executablePath: electron, args: [path.join(out, 'main.cjs')], env })
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(8000)
  await page.waitForFunction(() => window.controls)
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
  const panel = page.locator('#screencast-tools')
  const toggle = page.locator('[aria-controls="screencast-tools"]')
  assert.ok(await page.evaluate(() => window.controls.Modal === window.controls.commonJsModal))
  const surfaces = new Map()
  for (const locale of ['zh-CN', 'en-US']) for (const theme of ['light', 'dark']) {
    const labels = JSON.parse(await fs.readFile(path.join(root, 'src/common/langs', locale + '.json'), 'utf8'))
    await page.emulateMedia({ colorScheme: theme })
    await page.evaluate(({ locale, theme }) => {
      window.controls.language(locale)
      document.body.classList.toggle('-theme-with-dark-background', theme === 'dark')
    }, { locale, theme })
    assert.equal(await page.locator('html').getAttribute('lang'), locale)
    await toggle.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.title), labels.power)
    await page.keyboard.press('Space')
    assert.deepEqual(await page.evaluate(() => window.controls.inputs.at(-1)), ['screencastKey', 18])
    assert.equal(await panel.locator('.ui-toolbar-item-separator').count(), 3)
    assert.equal(await panel.locator('.ui-toolbar-item-space').count(), 1)
    assert.equal(await panel.locator('.ui-toolbar').evaluate(el => getComputedStyle(el).display), 'flex')
    await page.keyboard.press('Escape')
    assert.equal(await toggle.evaluate(el => el === document.activeElement), true)
    assert.equal(await panel.getAttribute('inert'), '')
    assert.ok(await panel.locator('.icon-power').evaluate(el => getComputedStyle(el, '::before').maskImage.includes('url(')))
    for (const platform of ['android', 'ios']) {
      await page.evaluate(p => window.controls.render(false, '', p), platform)
      const id = platform + '-mirror-tools'
      const nativeToggle = page.locator('[aria-controls="' + id + '"]')
      const nativePanel = page.locator('#' + id)
      await nativeToggle.focus()
      await page.keyboard.press('Enter')
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement.title), platform === 'ios' ? labels.plusIosHome : labels.back)
      await page.keyboard.press('Space')
      assert.deepEqual(await page.evaluate(() => window.controls.inputs.at(-1)), platform === 'ios' ? ['ios', 'home'] : ['android', 4])
      assert.equal(await nativePanel.locator('.ui-toolbar-item-space').count(), 1)
      if (platform === 'android') {
        assert.ok(await nativePanel.getByRole('button', { name: labels.androidSoundEnable, exact: true }).isEnabled())
        assert.equal(await nativePanel.getByRole('combobox', { name: labels.androidQuality }).inputValue(), 'default')
      }
      const record = nativePanel.getByRole('button', { name: labels.reportStart, exact: true })
      await record.press('Space')
      await page.getByText(labels.reportRecording, { exact: true }).waitFor()
      assert.equal(await nativePanel.getByRole('button', { name: labels.reportStop, exact: true }).getAttribute('aria-pressed'), 'true')
      const rewind = page.getByText(labels.rewindRecording, { exact: true })
      await nativePanel.getByRole('button', { name: labels.rewindStart, exact: true }).press('Space')
      await rewind.waitFor()
      await page.evaluate(() => window.controls.stopReport())
      assert.equal(await record.getAttribute('aria-pressed'), 'false')
      assert.ok(await rewind.isVisible())
      await nativePanel.getByRole('button', { name: labels.rewindStop, exact: true }).press('Space')
      await rewind.waitFor({ state: 'detached' })
      await page.keyboard.press('Escape')
      assert.ok(await nativeToggle.evaluate(el => el === document.activeElement))
      assert.equal(await nativePanel.getAttribute('inert'), '')
    }
    await page.evaluate(() => window.controls.render(false))

    const modal = page.locator('.ui-modal:visible')
    for (const confirm of [false, true]) {
      await page.evaluate(() => { window.answer = window.controls.Modal.confirm('<b>HTML</b> &lt;external&gt;') })
      const surface = await modal.locator('.ui-modal-body').evaluate(el => {
        const bounds = el.getBoundingClientRect()
        return { background: getComputedStyle(el).backgroundColor, fits: bounds.left >= 0 && bounds.right <= innerWidth }
      })
      assert.ok(surface.fits)
      surfaces.set(theme, surface.background)
      assert.equal(await modal.locator('b').innerText(), 'HTML')
      assert.ok((await modal.innerText()).includes('<external>'))
      const text = locale === 'zh-CN' ? ['取消', '确定'] : ['Cancel', 'OK']
      const button = modal.getByText(text[Number(confirm)], { exact: true })
      await button.click()
      assert.equal(await page.evaluate(() => window.answer), confirm)
    }
    await page.evaluate(() => {
      const long = document.createElement('div')
      long.style.height = '1600px'
      long.textContent = 'Long content'
      window.answer = window.controls.commonJsModal.confirm(long)
    })
    const geometry = await modal.evaluate(el => {
      const body = el.querySelector('.ui-modal-body')
      const content = el.querySelector('.ui-modal-content')
      const buttons = [...el.querySelectorAll('.ui-modal-button')]
      return {
        scrolls: content.scrollHeight > content.clientHeight && getComputedStyle(content).overflowY === 'auto',
        footerVisible: buttons.every(b => b.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom),
      }
    })
    assert.deepEqual(geometry, { scrolls: true, footerVisible: true })
    await modal.getByText(locale === 'zh-CN' ? '取消' : 'Cancel', { exact: true }).click()
    assert.equal(await page.evaluate(() => window.answer), false)
    await page.evaluate(() => { window.answer = window.controls.Modal.prompt('Prompt', 'seed') })
    await modal.locator('input').fill('输入 / value')
    await modal.locator('input').press('Enter')
    assert.equal(await page.evaluate(() => window.answer), '输入 / value')
    await page.evaluate(() => { window.answer = window.controls.Modal.prompt() })
    await modal.locator('.ui-modal-secondary').click()
    assert.equal(await page.evaluate(() => window.answer), null)
    await page.evaluate(() => { window.answer = window.controls.Modal.alert('<i>Alert</i>') })
    assert.equal(await modal.locator('i').innerText(), 'Alert')
    await modal.locator('.ui-modal-primary').click()
    await page.evaluate(() => window.answer)
    await page.evaluate(() => window.controls.render(true, 'first'))
    await modal.getByText('first', { exact: true }).waitFor()
    await page.evaluate(() => window.controls.render(true, 'second'))
    await modal.locator('.ui-modal-content > p').filter({ hasText: 'second' }).waitFor()
    await modal.locator('.ui-modal-icon-close').click()
    await modal.waitFor({ state: 'hidden' })
    console.log(locale, theme, 'passed')
  }
  assert.notEqual(surfaces.get('light'), surfaces.get('dark'))
  assert.equal(await page.evaluate(() => window.controls.closes()), 4)
  await page.evaluate(() => window.controls.unmount())
  assert.equal(await page.locator('.ui-toolbar, [aria-controls="screencast-tools"]').count(), 0)
  assert.deepEqual(errors, [])
  console.log(await app.evaluate(() => process.versions.electron), 'Electron, all four cases passed')
} finally {
  await app.close()
  await fs.rm(out, { recursive: true, force: true, maxRetries: 3 })
}
