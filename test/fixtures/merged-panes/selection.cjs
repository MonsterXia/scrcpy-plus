// SPDX-License-Identifier: MIT
// Use real toolbar events and preload calls, with no host clipboard or phone.
const assert = require('node:assert/strict')
const { ipcMain } = require('electron')
const tools = 'button[aria-controls$="-tools"]'
const button = '[data-copy-selection]'

module.exports = async function verifyCopy({ a, b, h, i, report, mouse, center, until, capturePane, labels }) {
  const initial = report.inputs.length
  const step = { name: 'copy-selection', actions: [], captures: [] }
  report.steps.push(step)
  let pending
  let dispatched = false
  ipcMain.handle('nativeMirrorSelection', (event, action) => {
    const source = [a, b].find(tile => tile.doc === event.sender)
    assert.ok(source && source.doc.mainFrame === event.senderFrame)
    step.actions.push([source.deviceKey, action])
    if (action === 'cancel') {
      pending?.resolve(dispatched ? 'write-failed' : 'cancelled')
      return 'cancelled'
    }
    assert.equal(action, 'copy')
    if (source === a) return 'copied'
    pending = Promise.withResolvers()
    return pending.promise
  })

  const click = async (tile, selector) => {
    const { x, y } = await center(tile, selector)
    mouse(tile, 'mouseDown', x, y)
    mouse(tile, 'mouseUp', x, y)
  }
  const status = async (tile, value) => {
    await until(() => tile.read(`document.querySelector('${button}').nextElementSibling.textContent === ${JSON.stringify(value)}`), 'copy status')
  }
  try {
    for (const tile of [h, i]) {
      assert.ok(!await tile.read(`document.querySelector('${button}') !== null`))
      const info = tile === h ? labels.mirrorSelectionHarmony : labels.mirrorSelectionUnsupported
      assert.ok(await tile.read(`document.body.textContent.includes(${JSON.stringify(info)})`))
    }
    for (const tile of [a, b]) {
      await tile.window.focusMirrorTile()
      await click(tile, tools)
      await until(() => tile.read(`!!document.querySelector('[data-visible="true"] ${button}:enabled')`), 'selection available')
      await tile.read(`document.querySelector('${button}').scrollIntoView({ block:'center', behavior:'instant' })`)
      await until(() => tile.read(`getComputedStyle(document.querySelector('${button}').closest('[data-visible]')).opacity === '1'`), 'visible tools')
      await status(tile, labels.mirrorSelectionHint)
      assert.equal(await tile.read("main.nativeMirrorSelection('copy')"), 'unavailable')
      await click(tile, button)
      await status(tile, tile === a ? labels.mirrorSelectionCopied : labels.mirrorSelectionBusy)
      step.captures.push(await capturePane(tile, tile === a ? 'selection-copied' : 'selection-cancel'))
      if (tile === b) {
        await click(tile, button)
        await status(tile, labels.mirrorSelectionCancelled)
        dispatched = true
        await click(tile, button)
        await status(tile, labels.mirrorSelectionBusy)
        await click(tile, button)
        await status(tile, labels.mirrorSelectionRejected)
        step.captures.push(await capturePane(tile, 'selection-unconfirmed'))
      }
      for (const type of ['keyDown', 'keyUp']) tile.doc.sendInputEvent({ type, keyCode: 'Escape' })
      await until(() => tile.read(`document.activeElement.matches('${tools}[aria-expanded="false"]')`), 'focus restored')
    }
    assert.deepEqual(step.actions, [[a.deviceKey, 'copy'], [b.deviceKey, 'copy'], [b.deviceKey, 'cancel'],
      [b.deviceKey, 'copy'], [b.deviceKey, 'cancel']])
    assert.equal(report.inputs.length, initial)
  } finally {
    pending?.resolve('cancelled')
    ipcMain.removeHandler('nativeMirrorSelection')
  }
}
