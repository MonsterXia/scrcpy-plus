// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { preview } = require('./workspace-stream-preview.cjs')

async function exercise(labels) {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const panel = () => document.querySelector('#panel-shell')
  const get = selector => panel()?.querySelector(selector)
  for (let i = 0; i < 100 && !get('.xterm textarea'); i++) await pause(40)
  const tabs = () => Array.from(panel().querySelectorAll('[role=tab]'))
  const select = (label) => Array.from(panel().querySelectorAll('button')).find(b => b.textContent === label)
  const original = get('.xterm textarea')
  const tab = tabs()[0]
  get('[data-add-shell]').click()
  await pause(60)
  tab.click()
  await pause(30)
  const shortcut = select(labels.shortcut)
  shortcut.focus()
  shortcut.click()
  await pause(30)
  const search = get('dialog input')
  search.focus()
  await pause(550)
  const dialogFocused = document.activeElement === search
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await pause(40)
  const returned = document.activeElement === shortcut
  document.querySelector('[data-navigation="devices"]').click()
  await pause(40)
  document.querySelector('[data-navigation="shell"]').click()
  await pause(80)
  const body = get('[role=tabpanel]:not([hidden])').getBoundingClientRect()
  const footer = get('footer').getBoundingClientRect()
  console.log('terminal panel metrics', body.height, footer.bottom, innerHeight)
  return { title: get('h1').textContent, dark: document.body.classList.contains('-theme-with-dark-background'),
    tabs: tabs().length, sameTerminal: get('.xterm textarea') === original, dialogFocused, returned,
    bodyHeight: Math.round(body.height), footerFits: footer.bottom <= innerHeight && footer.top >= body.bottom - 1 }
}
void preview('shell', async (contents, labels, theme) => {
  const result = await contents.executeJavaScript('(' + exercise.toString() + ')(' + JSON.stringify({ shortcut: labels.shortcut }) + ')')
  console.log(result)
  assert.ok(result.bodyHeight > 100)
  assert.deepEqual({ ...result, bodyHeight: undefined }, { title: labels.shell, dark: theme === 'dark', tabs: 2,
    sameTerminal: true, dialogFocused: true, returned: true, bodyHeight: undefined, footerFits: true })
})
