// SPDX-License-Identifier: MIT
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const profileKey = 'SCRCPY_ELECTRON_FIXTURE_PROFILE'

function launch(entry, prefix) {
  const executable = require('electron')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  try {
    const env = { ...process.env, [profileKey]: profile }
    delete env.ELECTRON_RUN_AS_NODE
    const result = spawnSync(executable, [entry], {
      env, stdio: 'inherit', timeout: 45_000, killSignal: 'SIGKILL', windowsHide: true,
    })
    if (result.error) throw result.error
    return result.status ?? 1
  } finally {
    // Chromium may release profile files only after the app has exited.
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10 })
  }
}

function profileDirectory() {
  const profile = process.env[profileKey]
  if (!profile) {
    console.error('Start this Electron fixture through Node.js')
    process.exit(1)
  }
  return profile
}

module.exports = { launch, profileDirectory }
