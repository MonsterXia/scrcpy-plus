// SPDX-License-Identifier: MIT
// Run only inside the private Windows copy created by check-electron-replacement.py.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { app, BrowserWindow } from 'electron'

function drawPixel() {
  const canvas = globalThis.document.createElement('canvas')
  canvas.width = canvas.height = 1
  const gl = canvas.getContext('webgl2')
  if (!gl) throw Error('WebGL2 unavailable')
  const program = gl.createProgram()
  function attach(kind, source) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader, '#version 300 es\n' + source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  attach(gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(0,0,0,1);gl_PointSize=1.0;}')
  attach(gl.FRAGMENT_SHADER, 'precision highp float;out vec4 color;void main(){color=vec4(0,1,0,1);}')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.drawArrays(gl.POINTS, 0, 1)
  const color = new Uint8Array(4)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color)
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return { color: [...color], renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) }
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false })
  await window.loadURL('about:blank')
  const result = await window.webContents.executeJavaScript(`(${drawPixel})()`)
  const software = app.commandLine.getSwitchValue('probe-library') === 'software'
  assert.match(result.renderer, software ? /SwiftShader/i : /D3D11/)
  const gpu = app.getAppMetrics().find(process => process.type === 'GPU')
  assert.ok(Number.isSafeInteger(gpu?.pid))
  // Read only this runtime's GPU process, after a shader has actually run.
  const command = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ' +
    `(Get-Process -Id ${gpu.pid} -Module | Where-Object { $_.ModuleName -ieq "d3dcompiler_47.dll" }).FileName`
  result.library = execFileSync('powershell.exe', ['-NoProfile', '-Command', command], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  }).trim()
  writeFileSync(app.commandLine.getSwitchValue('probe-report'), JSON.stringify(result), { flag: 'wx' })
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})
