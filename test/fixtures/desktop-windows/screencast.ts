// SPDX-License-Identifier: MIT
import { app, type BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageContents } from 'share/main/lib/window'
import { closeMergedMirrors, showMergedMirrors } from '../../../src/main/window/mergedMirrors'
import * as mirrors from '../../../src/main/window/screencast'
import { initMirrorPin } from '../../../src/main/window/mirrorPin'

export async function checkScreencast(workspace: BrowserWindow, until: (test: () => boolean) => Promise<void>) {
  const phone = { key: 'fixture-one', name: 'Fixture', platform: 'harmony' as const, ohosVersion: '', sdkVersion: '' }
  const other = { ...phone, key: 'fixture/二' }
  const storedName = 'screencast-' + encodeURIComponent(phone.key)
  const open = async (target: typeof phone) => {
    mirrors.showWin(target)
    const win = mirrors.getSources().find(source => source.deviceKey === target.key)!.window
    const doc = pageContents(win)
    await once(doc, 'did-finish-load')
    await until(() => win.isVisible())
    assert.equal(new URL(doc.getURL()).searchParams.get('page'), 'screencast')
    assert.ok(mirrors.isCaptureDocument(doc))
    return { win, doc, read: (js: string) => doc.executeJavaScript(js) }
  }
  initMirrorPin()
  const first = await open(phone)
  assert.deepEqual(first.win.getSize(), [440, 430])
  assert.equal(await first.read("main.getScreencastStore('scale')"), 0.75)
  assert.equal(await first.read("main.getScreencastStore('alwaysOnTop')"), true)
  assert.equal(first.win.isAlwaysOnTop(), true)
  await first.read(`main.mirrorPin(${first.win.id})`)
  assert.equal(first.win.isAlwaysOnTop(), false)
  assert.equal(await first.read("main.getScreencastStore('alwaysOnTop')"), false)
  await first.read("main.setScreencastStore('scale', 0.5)")
  const second = await open(other)
  assert.notDeepEqual(second.win.getSize(), [440, 430], 'an unstable identity must ignore old bounds')
  const details = await Promise.all([first, second].map(item => item.read('main.getScreencastTarget()')))
  assert.deepEqual(details.map(target => target.key), [phone.key, other.key])
  assert.notEqual(details[0].mirrorTitle, details[1].mirrorTitle)
  // Neither fixture has a stable identity. A temporary selection must not
  // change the legacy default or the other document's settings.
  assert.deepEqual(await first.read(`main.harmonyQuality(${details[0].documentGeneration}, 1)`),
    { scale: 1, status: 'temporary' })
  assert.deepEqual(await second.read(`main.harmonyQuality(${details[1].documentGeneration})`),
    { scale: 0.5, status: 'temporary' })
  mirrors.showWin(phone)
  await until(() => first.win.isFocused())
  assert.equal(mirrors.listSessions().length, 2)

  await first.read('main.fitScreencast(1200, 800, 40)')
  const fitted = first.win.getBounds()
  const [width, height] = first.win.getContentSize()
  assert.ok(Math.abs(width / (height - 40) - 1.5) < 0.02)
  const saved = join(app.getPath('userData'), 'data/window.json')
  await until(() => {
    try {
      const bounds = JSON.parse(readFileSync(saved, 'utf8'))[storedName].bounds
      return bounds.width === fitted.width && bounds.height === fitted.height
    } catch { return false }
  })
  showMergedMirrors(mirrors.getSources)
  await until(() => !!first.win.focusMirrorTile)
  await mirrors.showWin(phone)
  assert.ok(first.win.mirrorHost?.isFocused())
  assert.equal(await first.read('main.getScreencastTarget().then(t => t.key)'), phone.key)
  assert.deepEqual(await first.read(`main.harmonyQuality(${details[0].documentGeneration}, null)`),
    { scale: 0.5, status: 'temporary' })
  closeMergedMirrors()
  assert.equal(pageContents(first.win), first.doc)
  workspace.hide()
  first.win.close()
  await until(() => workspace.isVisible() && first.doc.isDestroyed())
  assert.ok(!mirrors.isCaptureDocument(first.doc))
  const [remaining] = mirrors.listSessions()
  assert.equal(remaining.deviceKey, other.key)
  assert.ok(await mirrors.closeSession(remaining.id, true))
  assert.ok(!mirrors.hasWindows())

  const reopened = await open(phone)
  assert.deepEqual(reopened.win.getSize(), [fitted.width, fitted.height])
  assert.equal(await reopened.read("main.getScreencastStore('scale')"), 0.5)
  mirrors.dispose()
  assert.ok(!mirrors.hasWindows() && !mirrors.isCaptureDocument(reopened.doc))
  console.log(JSON.stringify({ targets: 2, mergedDocumentPreserved: true, fittedSizeRestored: true }))
}
