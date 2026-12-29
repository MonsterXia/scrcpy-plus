// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const control = path.resolve(__dirname, '../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/control')

test('each Android controller delegates touch and cancels in the receive thread finally block', () => {
  const source = fs.readFileSync(path.join(control, 'Controller.java'), 'utf8')
  assert.match(source, /private\s+final\s+FingerTouch\s+fingerTouch\s*=\s*new\s+FingerTouch\(\)/)
  assert.match(source, /boolean\s+injectTouch\([\s\S]*?return\s+fingerTouch\.inject\(\s*event,\s*pointerId,\s*targetDisplayId\s*\)/)
  assert.match(source, /control\(\);[\s\S]*?finally\s*\{[^}]*fingerTouch\.cancel\(\);\s*\}\s*catch\s*\(RuntimeException\b[\s\S]*?listener\.onTerminated\(/)
})

test('Android FingerTouch cancels only its own accepted, unfinished single-finger gesture', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'android-finger-touch-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const fixtures = path.join(__dirname, 'fixtures/android-finger-touch')
  const sources = fs.readdirSync(fixtures).filter(name => name.endsWith('.java')).map(name => path.join(fixtures, name))
  const tool = name => process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : ''))
    : name
  try {
    execFileSync(tool('javac'), ['-encoding', 'UTF-8', '-cp', '.', '-d', '.', ...sources, path.join(control, 'FingerTouch.java')], { cwd })
  } catch (error) {
    if (error.code === 'ENOENT' && !process.env.JAVA_HOME) return t.skip('Requires a JDK (javac not found)')
    throw error
  }
  execFileSync(tool('java'), ['-ea', '-cp', '.', 'com.genymobile.scrcpy.control.FingerTouchCheck'], { cwd })
})
