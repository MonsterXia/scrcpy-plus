// Exercise layout and hit testing in Chromium with the production dialog and its styles.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import { compile } from 'sass'

const profile = await mkdtemp(path.join(tmpdir(), 'scrcpy-plus-dialog-'))
const require = createRequire(import.meta.url)
let application

try {
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import React, { useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { i18n } from './src/share/common/i18n'
        import { Dialog, DialogFooter } from './src/share/renderer/dialog/Dialog'
        import Confirm from './src/share/renderer/dialog/ConfirmDialog'

        window.setLocale = locale => i18n.locale(locale)
        function Details() {
          const [open, setOpen] = useState(false)
          const [confirm, setConfirm] = useState(false)
          return <>
            <button id="details" onClick={() => setOpen(true)}>Details</button>
            <Dialog visible={open} size="drawer" title="Details" closeLabel="Close"
              onDismiss={() => setOpen(false)} suspended={confirm}
              footer={<DialogFooter><button id="remove" onClick={() => setConfirm(true)}>Remove</button></DialogFooter>}>
              <p>{'Item '.repeat(240)}</p>
            </Dialog>
            <Confirm visible={confirm} title="Remove item" message={'Long message 长消息 '.repeat(240)}
              onCancel={() => setConfirm(false)} onConfirm={() => { throw Error('Unexpected confirmation') }}/>
          </>
        }
        createRoot(document.querySelector('main')).render(<Details/>)
      `,
    },
    bundle: true,
    outfile: path.join(profile, 'app.js'),
    plugins: [{
      name: 'dialog-styles',
      setup(builder) {
        builder.onLoad({ filter: /\.scss$/ }, ({ path }) => ({
          contents: compile(path).css,
          loader: 'local-css',
        }))
      },
    }],
  })
  await writeFile(path.join(profile, 'index.html'), `<!doctype html>
    <meta charset="utf-8"><link rel="stylesheet" href="app.css">
    <style>main{position:relative;width:310px;height:340px}</style>
    <main></main><script src="app.js"></script>`)
  await writeFile(path.join(profile, 'main.cjs'), `
    const { app, BrowserWindow } = require('electron')
    app.whenReady().then(() => {
      const win = new BrowserWindow({width: 360, height: 400})
      win.loadFile(require('node:path').join(__dirname, 'index.html'))
    })
  `)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  application = await _electron.launch({
    executablePath: require('electron'),
    args: ['--user-data-dir=' + path.join(profile, 'user-data'), path.join(profile, 'main.cjs')],
    env,
  })
  const page = await application.firstWindow()
  await page.locator('#details').waitFor()
  for (const [language, cancel] of [['en-US', 'Cancel'], ['zh-CN', '取消']]) {
    for (const theme of ['light', 'dark']) {
      const surface = theme === 'dark' ? 'rgb(32, 35, 41)' : 'rgb(255, 255, 255)'
      await page.evaluate(({ language, theme, surface }) => {
        window.setLocale(language)
        const style = document.documentElement.style
        style.colorScheme = theme
        style.setProperty('--workspace-surface', surface)
      }, { language, theme, surface })
      await page.locator('#details').click()
      const drawer = page.getByRole('dialog')
      assert.equal(await drawer.evaluate(el => getComputedStyle(el).backgroundColor), surface)
      await page.locator('#remove').click()
      const confirm = page.getByRole('alertdialog')
      await confirm.getByRole('button', { name: cancel }).waitFor()
      assert.ok(await confirm.locator('[data-confirm-cancel]').evaluate(el => el === document.activeElement))
      assert.ok(await page.locator('[role="dialog"][data-size="drawer"]').evaluate(el => el.inert))
      assert.ok(await confirm.getByRole('region').evaluate(el => el.scrollHeight > el.clientHeight))
      for (const button of await confirm.getByRole('button').all()) {
        assert.ok(await button.evaluate(el => {
          const r = el.getBoundingClientRect()
          const panel = el.closest('[role="alertdialog"]').getBoundingClientRect()
          return r.top >= panel.top && r.bottom <= panel.bottom &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        }), 'Each footer button must fit and receive pointer input')
      }
      await page.keyboard.press('Escape')
      assert.ok(await page.locator('#remove').evaluate(el => el === document.activeElement))
      await page.keyboard.press('Escape')
      assert.ok(await page.locator('#details').evaluate(el => el === document.activeElement))
    }
  }
  console.log('Passed drawer and confirmation layout, keyboard focus and dismissal in four language/theme combinations.')
} finally {
  await application?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
}
