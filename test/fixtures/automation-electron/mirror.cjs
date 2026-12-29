// SPDX-License-Identifier: MIT
// A synthetic mirror with real pointer and text events in an isolated window.
const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  const surface = document.querySelector('[data-mirror-touch]')
  const display = { width: 1080, height: 2400, rotation: 0 }
  const touch = (action, dx = 0, dy = 0) => ipcRenderer.invoke('simulated-mirror', {
    type: 'touch', action, display,
    // Snap CSS subpixels to the simulated display's pixel grid.
    x: Math.round(540 + dx) / display.width,
    y: Math.round(1800 + dy) / display.height,
  })
  for (const action of ['down', 'up']) {
    surface.addEventListener('pointer' + action, (e) => {
      const area = surface.getBoundingClientRect()
      void touch(action, e.clientX - area.left - area.width / 2, e.clientY - area.top - area.height / 2)
    })
  }
  // Keyboard activation has no pointer events. Do not replay the click following a pointer release.
  surface.addEventListener('click', async (event) => {
    if (event.detail !== 0) return
    await touch('down')
    await touch('up')
  })
  const input = document.querySelector('input')
  input.addEventListener('input', () => {
    void ipcRenderer.invoke('simulated-mirror', { type: 'text', text: input.value })
  })
})
