// SPDX-License-Identifier: MIT
// A synthetic mirror with real pointer and text events in an isolated window.
const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  const surface = document.querySelector('[data-mirror-touch]')
  const display = { width: 1080, height: 2400, rotation: 0 }
  for (const action of ['down', 'up']) {
    surface.addEventListener('pointer' + action, (e) => {
      const area = surface.getBoundingClientRect()
      void ipcRenderer.invoke('simulated-mirror', {
        type: 'touch', action,
        // Snap CSS subpixels to the simulated display's pixel grid.
        x: Math.round(540 + e.clientX - area.left - area.width / 2) / display.width,
        y: Math.round(1800 + e.clientY - area.top - area.height / 2) / display.height,
        display,
      })
    })
  }
  const input = document.querySelector('input')
  input.addEventListener('input', () => {
    void ipcRenderer.invoke('simulated-mirror', { type: 'text', text: input.value })
  })
})
