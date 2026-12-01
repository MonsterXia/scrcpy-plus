// SPDX-License-Identifier: MIT
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { runInAction } from 'mobx'
import Hilog from '../../../src/renderer/main/components/hilog/Hilog'
import { i18n, t } from '../../../src/common/util'
import store from './store'
import 'luna-logcat/css'
import 'luna-virtual-list/css'

export async function checkLog({ host, locale, theme, assert, until }) {
  const listeners = new Map(),
    closed = [],
    resumed = []
  window.main = {
    on(name, fn) {
      listeners.set(name, fn)
      return () => listeners.delete(name)
    },
    openHilog: async (key) => key,
    closeHilog: async (key) => closed.push(key),
    pauseHilog: async () => {},
    resumeHilog: async (key) => resumed.push(key),
  }
  i18n.locale(locale)
  runInAction(() => {
    store.theme = theme
  })
  host.style.height = '530px'
  const root = createRoot(host)
  root.render(createElement(Hilog))
  await until(() => resumed.includes('fixture'), 'open Android session')
  const logs = host.querySelector('.luna-logcat')
  assert(logs.classList.contains('luna-logcat-theme-' + theme), 'log theme')
  assert(
    host.querySelector('h1').innerText === t('androidLogcat'),
    'Android heading',
  )
  const viewport = logs.querySelector('.luna-virtual-list')
  const rows = () => [
    ...logs.querySelectorAll('.luna-virtual-list-items > .luna-logcat-entry'),
  ]
  const emit = (i, data = {}) =>
    listeners.get('hilogEntry')(store.target.key, {
      date: '2026-01-02T03:04:05.123',
      pid: 12,
      tid: 8,
      level: i % 2 ? 7 : 3,
      bundleName: 'PID12',
      tag: i % 2 ? 'FatalTag' : 'DebugTag',
      message: 'line-' + i,
      ...data,
    })
  const start = performance.now()
  for (let i = 0; i < 11000; i++) emit(i)
  const appendMs = Math.round(performance.now() - start)
  await until(
    () => rows().at(-1)?.textContent.endsWith('line-10999'),
    'follow 11,000 records',
  )
  assert(rows().length < 220, 'bounded log DOM')
  viewport.scrollTop = 0
  await until(
    () => rows()[0]?.textContent.endsWith('line-1000'),
    'retained first row',
  )
  const [view, priority] =
    logs.parentElement.parentElement.querySelectorAll('select')
  const select = (el, value) => {
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  select(priority, '7')
  await until(
    () =>
      rows().length &&
      rows().every(
        (row) => row.querySelector('.luna-logcat-priority').textContent === 'F',
      ),
    'fatal level',
  )
  const setSearch = (index, value) => {
    const input = host.querySelectorAll('input[type=search]')[index]
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  setSearch(0, 'missing')
  await until(
    () => host.innerText.includes(t('hilogNoResults')) && !rows().length,
    'no results',
  )
  setSearch(0, ' pID12 ')
  setSearch(1, ' faTal ')
  await until(
    () => rows().length && !host.innerText.includes(t('hilogNoResults')),
    'combined case-insensitive filters',
  )
  select(view, 'compact')
  await until(
    () => rows().length && !rows()[0].querySelector('.luna-logcat-tag'),
    'compact format',
  )
  const msg = rows()[0].querySelector('.luna-logcat-message')
  const menu = () => {
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    window.lastMenu.find((item) => item.label === t('copy')).click()
  }
  menu()
  assert(window.copied === msg.textContent, 'copy visible row after eviction')
  const range = new Range()
  range.setStart(msg.firstChild, 0)
  range.setEnd(msg.firstChild, 4)
  window.getSelection().removeAllRanges()
  window.getSelection().addRange(range)
  menu()
  assert(window.copied === 'line', 'copy selection')
  window.getSelection().removeAllRanges()
  const button = (key) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === t(key))
  button('scrollToEnd').click()
  await until(
    () =>
      rows().at(-1)?.textContent.endsWith('line-10999') &&
      viewport.scrollTop > 0,
    'scroll to filtered end',
  )
  host.querySelector('input[type=checkbox]').click()
  await until(
    () => logs.classList.contains('luna-logcat-wrap-long-lines'),
    'soft wrap',
  )
  button('clear').click()
  await until(() => !rows().length, 'clear')
  runInAction(() => {
    store.target = { platform: 'harmony', key: 'harmony', name: 'Test device' }
  })
  await until(() => resumed.includes('harmony'), 'open Hilog')
  select(priority, '2')
  select(view, 'standard')
  setSearch(0, '')
  setSearch(1, '')
  const literal = '<example> ' + '日志 message '.repeat(80)
  emit(1, { type: 0, domain: '00001', tag: 'Ui', level: 4, message: literal })
  await until(
    () => logs.querySelector('.luna-logcat-tag')?.textContent === 'A00001/Ui',
    'Hilog domain/tag',
  )
  assert(
    logs.querySelector('.luna-logcat-message').textContent === literal,
    'literal multiline-safe message',
  )
  assert(
    rows()[0].getBoundingClientRect().height > 42,
    'long line uses multiple lines',
  )
  assert(host.querySelector('h1').innerText === t('hilog'), 'Hilog heading')
  root.unmount()
  assert(
    listeners.size === 0 &&
      closed.includes('fixture') &&
      closed.includes('harmony'),
    'release sessions and listeners',
  )
  return {
    appended: 11000,
    firstRetained: 1000,
    lastRetained: 10999,
    appendMs,
    copiedSelection: window.copied,
  }
}
