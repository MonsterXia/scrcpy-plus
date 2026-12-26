// Real renderer/Luna/CSS in Electron; only device data and settings are simulated.
// Run after npm run build:renderer. No phone frames or user profile are accessed.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { _electron: electron } = require('playwright-core')
const root = path.resolve(__dirname, '..')

async function checkEditor(app, page, language, theme) {
  const labels = require('../src/common/langs/' + language + '.json')
  const open = page.locator('#panel-screenshot [data-action="annotate"]')
  const source = page.locator('#panel-screenshot .luna-image-viewer-image')
  const original = await source.getAttribute('src')
  const dialog = page.getByRole('dialog', { name: labels.markTitle })
  const button = name => dialog.getByRole('button', { name: labels[name], exact: true })
  const canvas = dialog.locator('canvas')
  await app.evaluate(({ BrowserWindow }, scale) =>
    BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(scale), theme === 'dark' ? 1.25 : 1)
  await open.click()
  await canvas.waitFor()
  assert.equal(await button('markSave').isDisabled(), true)
  await button('markArrow').click()
  await button('markArrow').focus()
  for (let i = 0; i < 10 && !await canvas.evaluate(el => el === document.activeElement); i++)
    await page.keyboard.press('Tab')
  assert.equal(await canvas.evaluate(el => el === document.activeElement), true, 'keyboard access to preview')
  for (const key of ['Enter', 'ArrowRight', 'Shift+ArrowUp', 'Enter']) await page.keyboard.press(key)
  assert.equal(await button('markSave').isEnabled(), true)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
    el.querySelector('footer').getBoundingClientRect().bottom <= innerHeight), 'footer remains reachable')
  await button('markUndo').click()
  assert.equal(await button('markSave').isEnabled(), false)
  await button('zoomIn').click()
  await canvas.focus()
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown')
  assert.ok(await canvas.evaluate(el => el.parentElement.scrollTop > 0), 'keyboard cursor scrolls into view')
  await button('markText').click()
  await dialog.getByRole('textbox').fill('Example')
  await canvas.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => window.annotationFixture.result()), undefined)
  assert.equal(await source.getAttribute('src'), original)
  await open.click()
  await canvas.waitFor()
  assert.ok(await button('markSave').isDisabled())
  await button('zoomIn').click()
  async function drag(from, to) {
    const position = await canvas.evaluate(canvas => {
      canvas.parentElement.scrollTop = 0
      canvas.parentElement.scrollLeft = 0
      const rect = canvas.getBoundingClientRect()
      return { left: rect.left, top: rect.top, sx: rect.width / canvas.width, sy: rect.height / canvas.height }
    })
    const move = ([x, y]) => page.mouse.move(position.left + x * position.sx, position.top + y * position.sy)
    await move(from)
    await page.mouse.down()
    await move(to)
    await page.mouse.up()
  }
  await drag([44, 72], [320, 168])
  await button('zoomOut').click()
  await button('rotateRight').click()
  await drag([45, 50], [-5, -5])
  await button('markBox').click()
  await drag([145, 60], [260, 170])
  await button('markSave').click()
  await page.waitForFunction(() => !document.querySelector('dialog footer button').disabled)
  assert.equal(await page.evaluate(() => window.annotationFixture.result()), undefined)
  assert.ok(await dialog.isVisible(), 'cancelled save retains draft')
  await page.evaluate(() => window.annotationFixture.confirm())
  await button('markSave').click()
  await dialog.waitFor({ state: 'hidden' })
  const bytes = Buffer.from(await page.evaluate(() => window.annotationFixture.result()), 'base64')
  const chunks = []
  let offset = 8
  while (offset < bytes.length) {
    const name = bytes.toString('ascii', offset + 4, offset + 8)
    chunks.push(name)
    offset += bytes.readUInt32BE(offset) + 12
    if (name === 'IEND') break
  }
  assert.ok(chunks.includes('IDAT') && chunks.at(-1) === 'IEND')
  assert.ok(chunks.every(name => ['IHDR', 'IDAT', 'IEND', 'sRGB', 'pHYs', 'gAMA', 'cHRM'].includes(name)), chunks.join(','))
  assert.equal(offset, bytes.length, 'no trailing data')
  const pixels = await page.evaluate(async original => {
    async function decode(src) {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return ctx
    }
    const src = await decode(original)
    const saved = await decode('data:image/png;base64,' + window.annotationFixture.result())
    const sourcePixels = src.getImageData(70, 96, 215, 45).data
    const mask = saved.getImageData(579, 70, 45, 215).data
    return {
      dimensions: [saved.canvas.width, saved.canvas.height],
      originalHadText: sourcePixels.some(value => value !== 255),
      opaque: mask.every((value, i) => value === (i % 4 === 3 ? 255 : 0)),
      corner: [...saved.getImageData(0, 0, 1, 1).data],
      outside: [...saved.getImageData(90, 90, 1, 1).data],
      red: saved.getImageData(120, 30, 160, 180).data.some((value, i) => i % 4 === 1 && value < 100),
    }
  }, original)
  assert.deepEqual(pixels, { dimensions: [720, 360], originalHadText: true, opaque: true,
    corner: [0, 0, 0, 255], outside: [255, 255, 255, 255], red: true })
  assert.equal(await source.getAttribute('src'), original, 'original image unchanged')
  console.log('Annotated PNG checked', language, theme, 'DPR', await page.evaluate(() => devicePixelRatio))
}

async function main() {
  const output = path.resolve(process.argv[2] || 'release/screenshot-navigation/report.json')
  await fs.mkdir(path.dirname(output), { recursive: true })
  const report = {
    boundary: 'Real Electron, production renderer, Panel and Luna ImageViewer/CSS. Simulated device image/settings in an isolated profile; no real device or installed-app acceptance.',
    cases: [],
  }
  const files = ['vendor/packages/luna-image-viewer/src/image-viewer/style.scss', 'src/renderer/main/components/workspace/Panel.tsx']
  report.sourceHashes = Object.fromEntries(await Promise.all(files.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')])))
  try {
    for (const language of ['en-US', 'zh-CN']) {
      for (const theme of ['light', 'dark']) {
        const env = { ...process.env, UI_LANGUAGE: language, UI_THEME: theme, UI_PAGE: 'screenshot', UI_ANNOTATION: '1' }
        delete env.ELECTRON_RUN_AS_NODE
        const app = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, 'ui-preview/main.cjs')], env })
        let profile
        try {
          profile = await app.evaluate(({ app }) => app.getPath('userData'))
          const page = await app.firstWindow()
          const errors = []
          page.on('pageerror', error => errors.push(error.message))
          const selector = '#panel-screenshot .luna-image-viewer-image'
          await page.waitForFunction(selector => {
            const img = document.querySelector(selector)
            return img?.complete && img.naturalWidth && img.classList.contains('luna-image-viewer-image-transition')
          }, selector)
          for (const width of [1180, 960]) {
            await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 800), width)
            for (const destination of ['application', 'shell', 'settings']) {
              await page.locator('[data-navigation="screenshot"]').click()
              await page.waitForFunction(() => document.querySelector('#panel-screenshot').getAttribute('aria-hidden') === 'false')
              // Allow initial resize/reset to settle, then rotate and zoom the real viewer.
              await page.waitForTimeout(350)
              // Use the production icon-bearing controls, independent of translation wording.
              for (const icon of ['rotate-right', 'zoom-in'])
                await page.locator(`#panel-screenshot button:has(.icon-${icon})`).click()
              await page.waitForTimeout(350)
              const sample = await page.evaluate(async ({ selector, destination }) => {
                const img = document.querySelector(selector)
                const before = img.style.cssText
                const button = document.querySelector(destination === 'settings' ? '[data-action="settings"]' : `[data-navigation="${destination}"]`)
                button.click()
                const samples = []
                const started = performance.now()
                // Every animation frame spanning the original 300ms visibility transition.
                do {
                  await new Promise(requestAnimationFrame)
                  samples.push({ elapsed: performance.now() - started, active: document.querySelector(`#panel-${destination}`).getAttribute('aria-hidden') === 'false', visibility: getComputedStyle(img).visibility })
                } while (performance.now() - started < 400)
                document.querySelector('[data-navigation="screenshot"]').click()
                await new Promise(requestAnimationFrame)
                await new Promise(requestAnimationFrame)
                return { samples, sameImage: img === document.querySelector(selector), geometryPreserved: before === img.style.cssText, returnedVisibility: getComputedStyle(img).visibility }
              }, { selector, destination })
              const entry = { language, theme, width, destination, ...sample }
              report.cases.push(entry)
              assert.ok(sample.samples.length > 1, 'must sample multiple rendering frames')
              assert.ok(sample.samples.every(frame => frame.active && frame.visibility === 'hidden'), `Screenshot remained visible after switching to ${destination}: ${JSON.stringify(sample.samples)}`)
              assert.equal(sample.sameImage, true, 'navigation must preserve the loaded image')
              assert.equal(sample.geometryPreserved, true, 'navigation must preserve zoom and rotation')
              assert.equal(sample.returnedVisibility, 'visible')
            }
          }
          await checkEditor(app, page, language, theme)
          assert.deepEqual(errors, [], 'renderer errors')
        } finally {
          await app.close()
          if (profile) await fs.rm(profile, { recursive: true, force: true })
        }
      }
    }
    report.passed = true
  } catch (error) {
    report.passed = false
    report.error = error.message
    process.exitCode = 1
  } finally {
    await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, output, error: report.error }))
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
