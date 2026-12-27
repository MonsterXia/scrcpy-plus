// SPDX-License-Identifier: MIT
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { runInAction } from 'mobx'
import DeviceLogs from '../../../src/renderer/main/components/deviceLogs/DeviceLogs'
import { i18n, t } from '../../../src/common/util'
import store from './store'
import LogViewer from '@scrcpy-plus/ui-log-viewer'
import '@scrcpy-plus/ui-log-viewer/css'
import '@scrcpy-plus/ui-virtual-list/css'

export async function checkLog({ host, locale, theme, assert, until }) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copied = text } },
  })
  const listeners = new Map(),
    closed = [],
    resumed = []
  let snapshot
  function report(key = store.toolDevice.key) {
    snapshot = undefined
    listeners.get('requestReportLogs')('report', key)
    return snapshot
  }
  window.main = {
    replyReportLogs: async (_, result) => { snapshot = result },
    on(name, fn) {
      listeners.set(name, fn)
      return () => listeners.delete(name)
    },
    openDeviceLogs: async (key) => key,
    closeDeviceLogs: async (key) => closed.push(key),
    pauseDeviceLogs: async () => {},
    resumeDeviceLogs: async (key) => resumed.push(key),
  }
  i18n.locale(locale)
  runInAction(() => {
    store.theme = theme
  })
  host.style.height = '530px'
  const root = createRoot(host)
  root.render(createElement(DeviceLogs))
  await until(() => resumed.includes('fixture'), 'open Android session')
  const logs = host.querySelector('.ui-log-viewer')
  assert(logs.classList.contains('ui-log-viewer-theme-' + theme), 'log theme')
  assert(
    host.querySelector('h1').innerText === (locale === 'zh-CN' ? '日志' : 'Logcat'),
    'Android heading uses the selected language',
  )
  const viewport = logs.querySelector('.ui-virtual-list')
  const rows = () => [
    ...logs.querySelectorAll('.ui-virtual-list-items > .ui-log-viewer-entry'),
  ]
  const button = (key) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === t(key))
  const download = async (key, expected) => {
    const control = button(key)
    assert(control && !control.disabled && control.getBoundingClientRect().right <= innerWidth, key)
    const file = window.readLogDownload()
    control.click()
    if (key === 'deviceLogSaveFiltered') {
      const result = report()
      assert(result.stream === store.toolDevice.key && result.rows.map(row => row.text).join('\n') === expected.join('\n'), 'report matches log export')
      assert(result.conditions.length && report('other') === 'unavailable', 'source and filters')
    }
    assert(await file === expected.join('\n'), 'unexpected file contents: ' + key)
  }
  const line = (i) => '01-02 03:04:05.123 12    8     ' +
    (i % 2 ? 'F FatalTag' : 'D DebugTag') + ': line-' + i
  const emit = (i, data = {}) =>
    listeners.get('deviceLogEntry')(store.toolDevice.key, {
      date: '2026-01-02T03:04:05.123',
      pid: 12,
      tid: 8,
      level: i % 2 ? 7 : 3,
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
        (row) => row.querySelector('.ui-log-viewer-priority').textContent === 'F',
      ),
    'fatal level',
  )
  await until(
    () =>
      rows().at(-1)?.textContent.endsWith('line-10999') &&
      viewport.scrollTop > 0,
    'filter change follows latest match after manual scroll',
  )
  const setSearch = (index, value) => {
    const input = host.querySelectorAll('input[type=search]')[index]
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const messageInput = host.querySelectorAll('input[type=search]')[2]
  assert(
    messageInput?.getAttribute('aria-label') === t('deviceLogSearchMessage'),
    'localized message search',
  )
  setSearch(0, 'missing')
  await until(
    () => host.innerText.includes(t('deviceLogNoResults')) && !rows().length,
    'no results',
  )
  setSearch(0, ' 12 ')
  await until(() => rows().length, 'PID match')
  setSearch(1, ' faTal ')
  await until(
    () => rows().length && !host.innerText.includes(t('deviceLogNoResults')),
    'combined case-insensitive filters',
  )
  setSearch(2, 'line-10998')
  await until(
    () => host.innerText.includes(t('deviceLogNoResults')) && !rows().length,
    'message cannot bypass minimum level or tag',
  )
  assert(button('deviceLogSaveFiltered').disabled, 'no fallback to all')
  assert(report().rows.length === 0, 'report never falls back to all logs')
  await download('deviceLogSaveAll', Array.from({ length: 10000 }, (_, i) => line(1000 + i)))
  setSearch(2, ' LINE-2001 ')
  await until(
    () => rows().length === 1 && rows()[0].textContent.endsWith('line-2001'),
    'find a retained message outside the viewport',
  )
  setSearch(2, '')
  await until(() => rows().at(-1)?.textContent.endsWith('line-10999'), 'restore matching rows')
  await download('deviceLogSaveFiltered', Array.from({ length: 5000 }, (_, i) => line(1001 + 2 * i)))
  select(view, 'compact')
  await until(
    () => rows().length && !rows()[0].querySelector('.ui-log-viewer-tag'),
    'compact format',
  )
  const msg = rows()[0].querySelector('.ui-log-viewer-message')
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
  const copiedSelection = window.copied
  window.getSelection().removeAllRanges()
  button('scrollToEnd').click()
  await until(
    () =>
      rows().at(-1)?.textContent.endsWith('line-10999') &&
      viewport.scrollTop > 0,
    'scroll to filtered end',
  )
  select(view, 'standard')
  await until(() => rows()[0]?.querySelector('.ui-log-viewer-tag'), 'standard format')
  const ordinaryHeight = rows().at(-1).getBoundingClientRect().height
  const trace = [
    '  Stack trace',
    '    at ' + 'long.symbol.'.repeat(100),
    ...Array.from({ length: 50 }, (_, i) => `    at frame-${i}`),
    '  ',
    '',
  ].join('\n')
  const widthBeforeTrace = viewport.scrollWidth
  emit(11001, { message: trace })
  const traceRow = () => rows().at(-1)
  await until(() => traceRow()?.textContent.includes('Stack trace'), 'tail follows stack trace')
  const traceHeight = traceRow().getBoundingClientRect().height
  assert(
    traceHeight === ordinaryHeight,
    `stack trace must not push neighboring records out of the unwrapped viewport (${traceHeight}px vs ${ordinaryHeight}px)`,
  )
  const traceMessage = () => traceRow()?.querySelector('.ui-log-viewer-message')
  assert(traceMessage().textContent === '  Stack trace', 'preview retains the first line and its indentation')
  assert(viewport.scrollWidth <= widthBeforeTrace, 'hidden frames do not widen the horizontal scroll range')
  setSearch(2, 'FRAME-37')
  await until(
    () => rows().length === 1 && traceMessage()?.textContent === '    at frame-37',
    'show the matching frame in a folded preview',
  )
  window.copied = undefined
  traceMessage().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  window.lastMenu.find((item) => item.label === t('copy')).click()
  assert(window.copied === trace, 'copy retains all stack trace whitespace from the preview')
  await download('deviceLogSaveFiltered', [line(11001).replace('line-11001', trace)])
  host.querySelector('input[type=checkbox]').click()
  await until(
    () => traceRow()?.getBoundingClientRect().height > viewport.clientHeight,
    'soft wrap shows the full stack trace on multiple lines',
  )
  assert(traceMessage().textContent === trace, 'full stack trace retains its original whitespace')
  setSearch(2, '')
  button('clear').click()
  await until(() => !rows().length, 'clear')
  runInAction(() => {
    store.toolDevice = { platform: 'harmony', key: 'harmony', name: 'Test device' }
  })
  await until(() => resumed.includes('harmony'), 'open Hilog')
  select(priority, '2')
  select(view, 'standard')
  const processFilter = host.querySelector('input[type=search]')
  assert(processFilter.value === '', 'Android PID is not a HiLog process filter')
  assert(processFilter.getAttribute('aria-label') === t('processName'), 'localized HiLog process search')
  setSearch(1, '')
  const literal = '<example> ' + '日志 message '.repeat(80)
  emit(1, { type: 0, domain: '00001', tag: 'Ui', level: 4, message: literal })
  await until(
    () => logs.querySelector('.ui-log-viewer-tag')?.textContent === 'A00001/Ui',
    'Hilog domain/tag',
  )
  assert(
    logs.querySelector('.ui-log-viewer-message').textContent === literal.trim(),
    'literal multiline-safe message',
  )
  assert(
    rows()[0].getBoundingClientRect().height > 42,
    'long line uses multiple lines',
  )
  assert(host.querySelector('h1').innerText === t('deviceLogs'), 'Hilog heading')
  const hilog = { type: 0, domain: '00001', tag: 'Ui', level: 4, processName: 'app.demo:worker' }
  const prefix = '01-02 03:04:05.123 12    8     I A00001/Ui: '
  emit(2, { ...hilog, message: 'first\n  Trace  \n' })
  setSearch(0, ':worker')
  setSearch(1, 'Ui')
  setSearch(2, 'trace')
  await until(() => rows().length === 1 && rows()[0].textContent.includes('first'), 'HiLog filtered')
  emit(3, { ...hilog, message: 'second trace' })
  emit(4, { ...hilog, message: 'other' })
  assert(report().conditions.includes(t('processName') + ' · :worker'), 'report lists the process filter')
  await download('deviceLogSaveFiltered', [prefix + 'first\n  Trace  \n', prefix + 'second trace'])
  await download('deviceLogSaveAll', [literal, 'first\n  Trace  \n', 'second trace', 'other'].map(m => prefix + m))
  root.unmount()
  assert(
    listeners.size === 0 &&
      closed.includes('fixture') &&
      closed.includes('harmony'),
    'release sessions and listeners',
  )
  const widget = new LogViewer(host, { maxNum: 100 })
  assert(
    widget.c('.ui-log-viewer-entry') === '.ui-log-viewer-entry',
    'prefix is idempotent',
  )
  assert(
    widget.c('<b class="tag">name</b>') ===
      '<b class="ui-log-viewer-tag">name</b>',
    'prefix HTML classes',
  )
  const entry = {
    date: new Date(),
    pid: 1,
    tid: 1,
    priority: 7,
    processLabel: 'example',
    tag: 'tag',
    message: '',
  }
  for (let i = 0; i < 105; i++) widget.append({ ...entry, message: 'cap-' + i })
  const list = host.querySelector('.ui-virtual-list')
  list.scrollTop = 0
  await until(
    () => list.scrollHeight > list.clientHeight,
    'bounded history layout',
  )
  list.scrollTop = 0
  await until(
    () => host.querySelector('.ui-log-viewer-message')?.textContent === 'cap-5',
    'small max trims immediately',
  )
  let menuArgs
  widget.on('contextmenu', (...args) => {
    menuArgs = args
  })
  const first = host.querySelector('.ui-log-viewer-entry')
  first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  assert(
    structuredClone(menuArgs[1]).message === 'cap-5',
    'row menu data is cloneable',
  )
  menuArgs[1].message = 'changed'
  first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  assert(
    menuArgs[1].message === 'cap-5',
    'menu result isolated from retained entry',
  )
  host.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  assert(menuArgs.length === 1, 'blank menu has no row')
  widget.setOption('maxNum', 5)
  await until(
    () => host.querySelectorAll('.ui-log-viewer-entry').length === 5,
    'lowered limit trims immediately',
  )
  widget.setOption('entries', [{ ...entry, priority: 1, message: '  raw  \n' }])
  await until(
    () => host.querySelector('.ui-log-viewer-message')?.textContent === 'raw',
    'trim display whitespace',
  )
  assert(
    host.querySelector('.ui-log-viewer-priority').textContent === '?',
    'unknown priority',
  )
  host
    .querySelector('.ui-log-viewer-entry')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  assert(menuArgs[1].message === '  raw  \n', 'menu receives original data')
  widget.destroy()
  return {
    appended: 11000,
    firstRetained: 1000,
    lastRetained: 10999,
    appendMs,
    copiedSelection,
  }
}
