// SPDX-License-Identifier: MIT
// Only the scrcpy replies are simulated. Use the built toolbar and preload.
const assert = require('node:assert/strict')
const { ipcMain } = require('electron')
const tools = 'button[aria-controls$="-tools"]'
const button = 'button[data-display-power]'
const hint = '#display-power-hint'

module.exports = async function verifyPower({ a, b, h, i, report, mouse, center, until, capturePane, labels, tap }) {
  const step = { name: 'display-power', actions: [], captures: [] }
  report.steps.push(step)
  const click = async (tile, selector) => {
    const { x, y } = await center(tile, selector)
    mouse(tile, 'mouseDown', x, y)
    mouse(tile, 'mouseUp', x, y)
  }
  const status = (tile, message, disabled = false) => until(() => tile.read(`(() => {
    const hint = document.querySelector('${hint}')
    const button = document.querySelector('${button}')
    return hint.innerText.includes(${JSON.stringify(message)}) &&
      hint.innerText.includes(${JSON.stringify(labels.androidDisplayRecovery)}) &&
      !button.disabled && button.ariaDisabled === String(${disabled}) && hint.scrollWidth <= hint.clientWidth + 1
  })()`), 'display status ' + message)
  const show = async tile => {
    await tile.window.focusMirrorTile()
    await click(tile, tools)
    await until(() => tile.read(`!!document.querySelector('[data-visible="true"] ${button}')`), 'display control')
    await tile.read(`document.querySelector('${hint}').scrollIntoView({ block:'center', behavior:'instant' })`)
    await until(() => tile.read(`getComputedStyle(document.querySelector('${button}').closest('[data-visible]')).opacity === '1'`), 'visible tools')
  }
  const hide = async tile => {
    for (const type of ['keyDown', 'keyUp']) tile.doc.sendInputEvent({ type, keyCode: 'Escape' })
    await until(() => tile.read(`document.activeElement.matches('${tools}[aria-expanded="false"]')`), 'focus restored')
  }
  const hold = Promise.withResolvers()
  ipcMain.handle('androidDisplayPower', async (event, action, epoch) => {
    const tile = [a, b].find(item => item.doc === event.sender)
    assert.ok(tile && event.senderFrame === tile.doc.mainFrame)
    assert.equal(epoch, tile.sequence)
    step.actions.push([tile.deviceKey, action])
    if (tile === a && action === 'off') await hold.promise
    const outcome = tile === b && action === 'off' ? 'unconfirmed' : action + '-accepted'
    tile.doc.send('androidDisplayPowerState', outcome)
    return true
  })
  try {
    for (const tile of [h, i]) assert.equal(await tile.read(`!!document.querySelector('${button}')`), false)
    const initial = report.inputs.length
    await show(a)
    await status(a, labels.androidDisplayHint)
    assert.equal(await a.read("main.androidDisplayPower('off', 1)"), false)
    await click(a, button)
    await status(a, labels.androidDisplayPending, true)
    // sendInputEvent only enqueues the click. Keep the reply on hold until
    // the renderer has actually handled the second click while disabled.
    await a.read(`document.querySelector('${button}').addEventListener('click', event => {
      window.repeatWhilePending = event.currentTarget.ariaDisabled
    }, { once: true })`)
    await click(a, button)
    await until(() => a.read("window.repeatWhilePending === 'true'"), 'repeat click while pending')
    assert.deepEqual(step.actions, [[a.deviceKey, 'off']])
    hold.resolve()
    await status(a, labels.androidDisplayOffAccepted)
    assert.equal(await a.read(`document.querySelector('${button}').textContent`), labels.androidDisplayOn)
    step.captures.push(await capturePane(a, 'computer-only'))
    assert.equal(report.inputs.length, initial)
    await hide(a)
    await tap(a)
    await show(b)
    await status(b, labels.androidDisplayHint)
    await click(b, button)
    await status(b, labels.androidDisplayUnconfirmed)
    assert.equal(await b.read(`document.querySelector('${hint}').role`), 'alert')
    step.captures.push(await capturePane(b, 'display-unconfirmed'))
    await click(b, button)
    await status(b, labels.androidDisplayOnAccepted)
    assert.equal(await b.read(`document.querySelector('${button}').dataset.displayPower`), 'off')
    await hide(b)
    await show(a)
    await status(a, labels.androidDisplayOffAccepted)
    await click(a, button)
    await status(a, labels.androidDisplayOnAccepted)
    step.captures.push(await capturePane(a, 'phone-display-restored'))
    await hide(a)
    assert.deepEqual(step.actions, [[a.deviceKey, 'off'], [b.deviceKey, 'off'], [b.deviceKey, 'on'], [a.deviceKey, 'on']])
    assert.equal(report.inputs.length, initial + 2)
  } finally {
    hold.resolve()
    ipcMain.removeHandler('androidDisplayPower')
  }
}
