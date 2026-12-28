// SPDX-License-Identifier: MIT
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { env, platform } from 'node:process'
import type { Recognition } from 'common/screenshotOcr'

// This fixed program runs through the system JXA bridge. Only the cropped
// PNG goes to stdin. Neither the image nor a result becomes script source.
const vision = `
ObjC.import('Foundation')
ObjC.import('Vision')
function run() {
  var bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  var request = $.VNRecognizeTextRequest.alloc.init
  request.recognitionLevel = $.VNRequestTextRecognitionLevelAccurate
  var supported = ObjC.deepUnwrap(request.supportedRecognitionLanguagesAndReturnError(null))
  if (!supported || supported.indexOf('zh-Hans') < 0 || supported.indexOf('en-US') < 0)
    return 'unavailable'
  request.recognitionLanguages = ['zh-Hans', 'en-US']
  request.usesLanguageCorrection = false
  var handler = $.VNImageRequestHandler.alloc.initWithDataOptions(bytes, $({}))
  if (!handler.performRequestsError([request], null)) return 'failed'
  var results = request.results
  var lines = []
  for (var i = 0; i < results.count; i++) {
    var item = results.objectAtIndex(i)
    var best = item.topCandidates(1)
    if (best.count) {
      var box = item.boundingBox
      lines.push({ text: ObjC.unwrap(best.objectAtIndex(0).string), x: box.origin.x,
                   y: 1 - box.origin.y - box.size.height / 2, height: box.size.height })
    }
  }
  return JSON.stringify(lines)
}
`

interface Observation { text: string; x: number; y: number; height: number }

function visionText(output: string) {
  const lines: Observation[] = JSON.parse(output)
  if (!Array.isArray(lines)) throw Error('Invalid OCR result')
  const rows: Observation[][] = []
  for (const item of lines.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && item.y - row[0].y < Math.min(row[0].height, item.height) / 2) row.push(item)
    else rows.push([item])
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x).map(item => item.text).join(' ')).join('\n')
}

interface Engine {
  executable: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd: string
  kind: 'vision' | 'tesseract'
}

async function localEngine(): Promise<Engine | undefined> {
  if (platform === 'darwin') return {
    kind: 'vision', executable: '/usr/bin/osascript', args: ['-l', 'JavaScript', '-e', vision],
    cwd: '/', env: { PATH: '/usr/bin:/bin', LC_ALL: 'en_US.UTF-8' },
  }
  if (platform !== 'win32') return
  // Do not resolve binaries or language files through PATH, a renderer
  // argument, the current directory, or an inherited TESSDATA_PREFIX.
  const root = env.ProgramFiles
  if (!root || !/^[a-z]:[\\/]/i.test(root)) return
  const cwd = win32.join(root, 'Tesseract-OCR')
  const executable = win32.join(cwd, 'tesseract.exe')
  const data = win32.join(cwd, 'tessdata')
  for (const file of [executable, win32.join(data, 'chi_sim.traineddata'), win32.join(data, 'eng.traineddata')]) {
    const info = await stat(file).catch(() => undefined)
    if (!info?.isFile() || info.size === 0) return
  }
  return {
    kind: 'tesseract', executable, cwd,
    args: ['stdin', 'stdout', '--tessdata-dir', data, '-l', 'chi_sim+eng', '--psm', '6', '--dpi', '150'],
    env: { SystemRoot: env.SystemRoot, OMP_THREAD_LIMIT: '2' },
  }
}

function result(engine: Engine, code: number | null, stdout: string, stderr: string): Recognition {
  const output = stdout.trim()
  // Tesseract can exit successfully with one of the two languages missing.
  if (engine.kind === 'tesseract' && /error opening data file|failed loading language|couldn.t load any languages/i.test(stderr))
    return { status: 'unavailable' }
  if (code !== 0) return { status: 'failed' }
  if (engine.kind === 'vision' && (output === 'unavailable' || output === 'failed')) return { status: output }
  const text = (engine.kind === 'vision' ? visionText(output) : output).replace(/\r\n?/g, '\n').trim()
  return text ? { status: 'ok', text } : { status: 'empty' }
}

export async function recognizeCrop(png: Buffer, signal: AbortSignal): Promise<Recognition> {
  const engine = await localEngine()
  if (signal.aborted) return { status: 'cancelled' }
  if (!engine) return { status: 'unavailable' }
  return new Promise(resolve => {
    const child = spawn(engine.executable, engine.args, {
      cwd: engine.cwd, env: engine.env, windowsHide: true, shell: false, stdio: 'pipe',
    })
    const out: Buffer[] = [], errors: Buffer[] = []
    let bytes = 0, failed = false, unavailable = false
    function stop() {
      failed = true
      child.kill('SIGKILL')
    }
    const timer = setTimeout(stop, 30000)
    signal.addEventListener('abort', stop, { once: true })
    function collect(target: Buffer[], chunk: Buffer) {
      if (failed) return
      bytes += chunk.length
      if (bytes > 1024 * 1024) stop()
      else target.push(chunk)
    }
    child.stdout.on('data', chunk => collect(out, chunk))
    child.stderr.on('data', chunk => collect(errors, chunk))
    child.on('error', (error: NodeJS.ErrnoException) => {
      unavailable = error.code === 'ENOENT' || error.code === 'EACCES'
      failed = true
    })
    child.stdout.on('error', stop)
    child.stderr.on('error', stop)
    child.stdin.on('error', stop)
    child.on('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (signal.aborted) return resolve({ status: 'cancelled' })
      if (unavailable) return resolve({ status: 'unavailable' })
      if (failed) return resolve({ status: 'failed' })
      try {
        resolve(result(engine, code, Buffer.concat(out).toString('utf8'), Buffer.concat(errors).toString('utf8')))
      } catch { resolve({ status: 'failed' }) }
    })
    child.stdin.end(png)
  })
}
