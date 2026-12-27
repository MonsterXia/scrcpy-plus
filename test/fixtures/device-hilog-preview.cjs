// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { preview } = require('./workspace-stream-preview.cjs')

async function exercise(labels) {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const host = () => document.querySelector('#panel-hilog')
  const find = s => host()?.querySelector(s)
  const button = text => Array.from(host().querySelectorAll('button')).find(b => b.textContent === text)
  for (let i = 0; i < 120 && !host()?.textContent.includes('Simulated log entry'); i++) await pause(40)
  const widget = find('.ui-log-viewer')
  const message = find('.ui-log-viewer-message')?.textContent
  const tag = find('.ui-log-viewer-tag')?.textContent
  const filter = find('input[type=search]')
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  filter.focus()
  set.call(filter, 'absent:worker')
  filter.dispatchEvent(new Event('input', { bubbles: true }))
  await pause(40)
  const filtered = host().textContent.includes(labels.deviceLogNoResults) && button(labels.deviceLogSaveFiltered).disabled && !button(labels.deviceLogSaveAll).disabled
  button(labels.pause).click()
  find('input[type=checkbox]').click()
  await pause(40)
  document.querySelector('[data-navigation="devices"]').click()
  await pause(40)
  document.querySelector('[data-navigation="hilog"]').click()
  await pause(60)
  const kept = filter.value === 'absent:worker' && !!button(labels.resume) && find('input[type=checkbox]').checked
  const rect = widget.getBoundingClientRect()
  const footer = find('footer').getBoundingClientRect()
  return { title: find('h1').textContent, filterLabel: filter.getAttribute('aria-label'), dark: document.body.classList.contains('-theme-with-dark-background'),
    message, tag, filtered, kept, height: Math.round(rect.height), fits: footer.bottom <= innerHeight && rect.bottom <= footer.top + 1 }
}
void preview('hilog', async (contents, labels, theme) => {
  const text = Object.fromEntries(['deviceLogNoResults','deviceLogSaveFiltered','deviceLogSaveAll','pause','resume'].map(key => [key, labels[key]]))
  const result = await contents.executeJavaScript('(' + exercise.toString() + ')(' + JSON.stringify(text) + ')')
  console.log(result)
  assert.ok(result.height > 100)
  assert.deepEqual({ ...result, height: undefined }, { title: labels.deviceLogs, filterLabel: labels.processName, dark: theme === 'dark',
    message: 'Simulated log entry: renderer preview ready.', tag: 'A0001/Sample', filtered: true, kept: true,
    height: undefined, fits: true })
})
