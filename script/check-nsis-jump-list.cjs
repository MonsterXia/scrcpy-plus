// Exercise the Windows Shell's custom destination store on a disposable CI runner.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { appId } = require('../package.json')

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  throw new Error('Jump List checks require a disposable Windows GitHub runner')
}

const [mode, executable, marker] = process.argv.slice(2)
if (process.type === 'browser') {
  const { app } = require('electron')
  app.setAppUserModelId(appId)
  app.whenReady().then(() => {
    const result = app.setJumpList([{ type: 'tasks', items: [{
      type: 'task', program: executable, args: marker, title: marker,
      iconPath: executable, iconIndex: 0,
    }] }])
    if (result !== 'ok') console.error('SetJumpList:', result)
    app.exit(result === 'ok' ? 0 : 1)
  }).catch(error => { console.error(error); app.exit(1) })
} else {
  check().catch(error => { console.error(error); process.exitCode = 1 })
}

async function check() {
  if (!marker || !['seed', 'removed'].includes(mode)) throw new Error('Expected seed or removed, executable and unique marker')
  if (mode === 'seed') {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nsis-jumplist-'))
    try {
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      const result = spawnSync(require('electron'), [__filename, mode, executable, marker, '--user-data-dir=' + profile],
        { stdio: 'inherit', env, timeout: 30000 })
      if (result.status !== 0) throw result.error || new Error('Could not seed the custom Jump List')
    } finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
  const directory = path.join(process.env.APPDATA, 'Microsoft/Windows/Recent/CustomDestinations')
  const bytes = Buffer.from(marker, 'utf16le')
  for (let attempt = 0; attempt < 20; attempt++) {
    const files = fs.existsSync(directory) ? fs.readdirSync(directory) : []
    const present = files.filter(name => name.endsWith('.customDestinations-ms'))
      .some(name => fs.readFileSync(path.join(directory, name)).includes(bytes))
    if (present === (mode === 'seed')) {
      console.log(`Custom Jump List marker ${present ? 'present before' : 'removed after'} uninstall for ${appId}`)
      return
    }
    await delay(250)
  }
  throw new Error(`Unexpected Shell Jump List contents after ${mode}`)
}
