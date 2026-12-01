// SPDX-License-Identifier: MIT
// Exercise the production workspace against the simulated device in ui-preview.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const esbuild = require('esbuild')
const sass = require('sass')
const { _electron: electron } = require('playwright-core')

async function previewFixture() {
  // The desktop video window uses FilePreview with a fixed video MIME type.
  // Mount its real picture branch separately with a local image and its scoped styles.
  const result = await esbuild.build({
    stdin: { contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import FilePreview from './src/share/renderer/components/FilePreview'
      import { i18n } from './src/share/common/i18n'
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:Canvas'
      document.body.append(host)
      const root = createRoot(host)
      i18n.locale(document.documentElement.lang)
      window.showFile = (name, url) => root.render(React.createElement(FilePreview, {
        file: { name, mime: 'image/png' }, url
      }))
      window.closeFile = () => { root.unmount(); host.remove() }
    `, resolveDir: process.cwd(), loader: 'js' },
    alias: { share: path.resolve('src/share') },
    jsx: 'automatic', bundle: true, write: false, outdir: 'release/luna-layout',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'preview-styles', setup(build) {
      build.onLoad({ filter: /\.module\.scss$/ }, args =>
        ({ contents: sass.compile(args.path).css, loader: 'local-css' }))
    } }],
  })
  return Object.fromEntries(result.outputFiles.map(file => [path.extname(file.path), file.text]))
}

async function layout(page, app) {
  const area = page.locator('[data-layout]')
  const canvas = area.locator('canvas.luna-image-viewer-image')
  await canvas.waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelector('[data-layout] canvas')?.clientWidth > 0)
  assert.equal(await canvas.evaluate(c => c.width), 360)

  // Select a child using an image coordinate. The app converts display pixels
  // to device pixels, expands the ancestry and fills the properties pane.
  const box = await canvas.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 65 / 720)
  const selected = area.locator('.luna-dom-viewer-selected')
  await selected.filter({ hasText: 'Text' }).waitFor()
  await area.getByRole('button', { name: 'Example screen', exact: true }).waitFor()
  const pixel = () => canvas.evaluate(el => [...el.getContext('2d').getImageData(100, 160, 1, 1).data])
  const unselected = await pixel()
  await area.locator('button:has(.icon-expand)').click()
  await area.locator('.luna-dom-viewer-tree-item').filter({ hasText: 'type="Button"' }).first().click()
  await area.getByRole('button', { name: 'Continue', exact: true }).waitFor()
  const highlighted = await pixel()
  assert.notDeepEqual(highlighted, unselected, 'tree selection must paint the corresponding canvas bounds')
  await area.locator('button:has(.icon-rotate-right)').click()
  await area.locator('button:has(.icon-zoom-in)').click()
  await canvas.evaluate(async el => {
    await new Promise(requestAnimationFrame)
    await Promise.all(el.getAnimations().map(animation => animation.finished))
  })
  const rotated = await canvas.boundingBox()
  await page.mouse.click(rotated.x + rotated.width * (1 - 80 / 720), rotated.y + rotated.height / 2)
  await area.getByRole('button', { name: 'Example screen', exact: true }).waitFor()
  await area.locator('button:has(.icon-reset)').click()
  const rootRow = area.locator('.luna-dom-viewer-tree-item').first()
  await rootRow.locator('.luna-dom-viewer-toggle').click()
  assert.equal(await rootRow.getAttribute('aria-expanded'), 'false')
  assert.equal(await rootRow.evaluate(el => el === document.activeElement), true)
  await area.locator('button:has(.icon-collapse)').click()
  await area.locator('[role=tree]').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await selected.count(), 1)

  const bar = area.locator('.luna-split-pane-resizer').first()
  await page.waitForFunction(() => document.querySelectorAll('[data-layout] .luna-split-pane-resizer').length === 2)
  const weights = () => page.evaluate(async () => (await main.getMainStore('layout')).weights)
  const before = await weights()
  const handle = await bar.boundingBox()
  await page.mouse.move(handle.x + 2, handle.y + 20)
  await page.mouse.down()
  await page.mouse.move(handle.x + 32, handle.y + 20, { steps: 3 })
  assert.deepEqual(await weights(), before)
  await page.mouse.up()
  await page.waitForFunction(async old => (await main.getMainStore('layout')).weights[0] > old, before[0])
  const after = await weights()
  assert.ok(Math.abs(after[0] + after[1] - before[0] - before[1]) < 0.000001)
  assert.equal(after[2], before[2])
  const size = async width => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 820), width)
  await size(900)
  await page.waitForFunction(() => document.querySelectorAll('[data-layout] .luna-split-pane-resizer').length === 1)
  await area.locator('button[aria-haspopup=dialog]').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await size(1600)
  await page.waitForFunction(() => document.querySelectorAll('[data-layout] .luna-split-pane-resizer').length === 2)
  assert.deepEqual(await weights(), after)
  return { before, after }
}

async function preview(page, bundle, url) {
  await page.addStyleTag({ content: bundle['.css'] })
  await page.addScriptTag({ content: bundle['.js'] })
  await page.evaluate(url => showFile('sample.png', url), url)
  const picture = page.locator('[role=img][aria-label="sample.png"] img')
  await picture.waitFor()
  assert.equal(await picture.evaluate(i => i.naturalHeight), 720)
  const width = await picture.evaluate(i => parseFloat(i.style.width))
  await picture.hover()
  await page.mouse.wheel(0, -100)
  await page.waitForFunction(w => parseFloat(document.querySelector('[aria-label="sample.png"] img').style.width) > w, width)
  await page.evaluate(() => {
    window.firstFilePicture = document.querySelector('[aria-label="sample.png"] img')
    document.body.classList.toggle('-theme-with-dark-background')
  })
  await page.waitForFunction(() => document.querySelector('[aria-label="sample.png"]').classList
    .contains('luna-image-viewer-theme-dark') === document.body.classList.contains('-theme-with-dark-background'))
  await page.evaluate(url => showFile('second.png', url + '#second'), url)
  await page.locator('[aria-label="second.png"] img').waitFor()
  assert.equal(await page.evaluate(() => firstFilePicture.isConnected), false)
  await page.evaluate(() => closeFile())
  assert.equal(await page.locator('[aria-label="second.png"]').count(), 0)
}

async function run() {
  const output = path.resolve(process.argv[2] || 'release/luna-layout/electron.json')
  const profiles = path.join(path.dirname(output), 'profiles')
  await fs.mkdir(profiles, { recursive: true })
  const data = await fs.readFile(path.join(__dirname, 'ui-preview/sample-screen.png'))
  const bundle = await previewFixture()
  const results = []
  for (const language of ['en-US', 'zh-CN']) for (const theme of ['light', 'dark']) {
    const env = { ...process.env, TMP: profiles, TEMP: profiles, UI_PAGE: 'layout', UI_WIDTH: '1600', UI_HEIGHT: '820', UI_LANGUAGE: language, UI_THEME: theme }
    delete env.ELECTRON_RUN_AS_NODE
    const app = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, 'ui-preview/main.cjs')], env })
    let profile
    try {
      profile = await app.evaluate(({ app }) => app.getPath('userData'))
      const page = await app.firstWindow()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.waitForFunction(([lang, dark]) => document.documentElement.lang === lang &&
        document.body.classList.contains('-theme-with-dark-background') === dark, [language, theme === 'dark'])
      const weights = await layout(page, app)
      await page.evaluate(() => {
        const outer = document.body.appendChild(document.createElement('div'))
        outer.style.cssText = 'position:fixed;width:410px;height:300px'
        const pane = outer.appendChild(document.createElement('div'))
        pane.className = 'luna-split-pane luna-split-pane-vertical'
        const box = pane.getBoundingClientRect()
        outer.remove()
        if (box.width !== 410 || box.height !== 300) throw Error('Standalone split pane did not fill its parent')
      })
      await preview(page, bundle, 'data:image/png;base64,' + data.toString('base64'))
      assert.deepEqual(errors, [])
      results.push({ language, theme, weights })
      console.log(language, theme, 'passed')
    } finally {
      await app.close()
      if (profile && path.dirname(profile) === profiles) await fs.rm(profile, { recursive: true, force: true })
    }
  }
  await fs.writeFile(output, JSON.stringify(results, null, 2) + '\n')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
