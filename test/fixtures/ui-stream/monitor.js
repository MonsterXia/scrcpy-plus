// SPDX-License-Identifier: MIT
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { runInAction } from 'mobx'
import Graph from '../../../src/share/renderer/process/components/Graph'
import { i18n, t } from '../../../src/share/common/i18n'
import store from './store'
import PerformanceMonitor from '@scrcpy-plus/ui-performance-monitor'
import '@scrcpy-plus/ui-performance-monitor/css'

export async function checkMonitor({
  host,
  locale,
  theme,
  assert,
  until,
  sleep,
}) {
  i18n.locale(locale)
  const axis = new Set()
  const fillText = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
    axis.add(text)
    return fillText.call(this, text, ...args)
  }
  runInAction(() => {
    store.theme = theme
  })
  const ipc = []
  window.main = {
    async getCpuAndMem() {
      const sample = await window.measureProcess()
      ipc.push(sample)
      return sample
    },
  }
  const root = createRoot(host)
  root.render(createElement(Graph))
  const charts = () => [...host.querySelectorAll('canvas')]
  const labels = () =>
    [...host.querySelectorAll('.ui-performance-monitor-value')].map(
      (el) => el.textContent,
    )
  await until(
    () => charts().length === 2 && labels()[1]?.endsWith('GB'),
    'two native process charts',
  )
  const first = ipc[0]
  assert(
    Number(first.memory) > 0 && Number(first.cpu) >= 0,
    'native working set and cpu',
  )
  const expected = [
    Number(first.cpu.toFixed(1)) + '%',
    Number((first.memory / 1048576).toFixed(2)) + 'GB',
  ]
  assert(
    labels().join() === expected.join(),
    'formatted native CPU and memory values',
  )
  assert(
    host.querySelectorAll('.ui-performance-monitor-theme-' + theme).length ===
      2,
    'chart theme',
  )
  assert(
    host.querySelectorAll('.ui-performance-monitor-title')[1].textContent ===
      t('memory'),
    'localized memory header',
  )
  const scale = []
  const originalRatio = devicePixelRatio
  for (const zoom of [1, 1.25, 1.5]) {
    await window.zoomProcess(zoom)
    await until(
      () =>
        Math.abs(devicePixelRatio - originalRatio * zoom) < 0.02 &&
        charts().every(
          (c) =>
            c.width === Math.round(c.clientWidth * devicePixelRatio) &&
            c.height === Math.round(c.clientHeight * devicePixelRatio),
        ),
      'canvas backing size at ' + zoom,
    )
    const c = charts()[0]
    assert(c.clientHeight === 46 && c.width > 100, 'configured dimensions')
    scale.push([zoom, c.width, c.height])
  }
  await until(() => ipc.length >= 2, 'second process poll')
  const canvas = charts()[1]
  assert(axis.has('100%') && axis.has('50%'), 'fixed CPU scale labels')
  assert(
    [...axis].some((text) => /^\d{2}:\d{2}:\d{2}$/.test(text)),
    'wall-clock scale',
  )
  const pixels = canvas
    .getContext('2d')
    .getImageData(0, 0, canvas.width, canvas.height).data
  assert(
    pixels.some(
      (n, i) => i % 4 === 1 && n > pixels[i - 1] && pixels[i + 2] > 0,
    ),
    'drawn memory series',
  )
  root.unmount()
  const finalCount = ipc.length
  const nativeHost = document.createElement('div')
  host.append(nativeHost)
  let calls = 0
  const monitor = new PerformanceMonitor(nativeHost, {
    title: 'CPU',
    unit: '%',
    max: 100,
    theme,
    data: () => ++calls,
  })
  monitor.start()
  monitor.start()
  await until(() => calls >= 2, 'start and resample')
  monitor.stop()
  const stopped = calls
  await sleep(650)
  assert(stopped === calls, 'stop cancels interval')
  monitor.setOption({
    title: 'Memory',
    unit: 'GB',
    smooth: false,
    max: 0,
    color: '#ff8800',
    height: 72,
  })
  assert(
    nativeHost.querySelector('canvas').clientHeight === 72,
    'dynamic chart height',
  )
  monitor.start()
  await until(() => calls > stopped, 'restart takes new sample')
  monitor.destroy()
  CanvasRenderingContext2D.prototype.fillText = fillText
  const destroyed = calls
  await sleep(2200)
  assert(
    !nativeHost.children.length &&
      calls === destroyed &&
      ipc.length === finalCount,
    'unmount stops both polling layers',
  )
  return {
    samples: finalCount,
    labels: expected,
    canvasSizes: scale,
    stoppedCalls: stopped,
  }
}
