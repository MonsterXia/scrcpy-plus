// SPDX-License-Identifier: MIT
// After build:preload and build:renderer, run node script/check-merged-panes.cjs [--media] [evidence root].
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')

async function verify() {
  const root = path.resolve(__dirname, '..')
  const media = process.argv[2] === '--media'
  const base = path.resolve(process.argv[media ? 3 : 2] || path.join(root, '.device-regression/evidence'))
  fs.mkdirSync(base, { recursive: true })
  const evidence = fs.mkdtempSync(path.join(base, media ? 'mirror-media-' : 'merged-panes-'))
  console.log('Evidence:', evidence)
  const report = { scope: 'Electron, simulated mirror devices', instances: [], cleaned: false, passed: false }
  const entry = path.join(root, 'test/fixtures/merged-panes', media ? 'media.cjs' : 'main.cjs')
  const temp = fs.realpathSync(require('node:os').tmpdir())
  try {
    for (const locale of ['en-US', 'zh-CN']) {
      const profile = fs.mkdtempSync(path.join(temp, 'merged-panes-'))
      const { args, env } = desktopProbeOptions(profile, { args: [entry] })
      delete env.ELECTRON_RUN_AS_NODE
      env.PANES_LOCALE = locale
      env.PANES_EVIDENCE = evidence
      report.cleaned = false
      try {
        execFileSync(require('electron'), args, { cwd: root, env, stdio: 'inherit', windowsHide: true, timeout: 45000 })
        const result = JSON.parse(fs.readFileSync(path.join(evidence, locale + '.json'), 'utf8'))
        assert.equal(result.locale, locale)
        assert.ok(result.passed)
        for (const step of result.steps) for (const png of step.captures || [])
          assert.ok(fs.statSync(path.join(evidence, png)).size > 0)
        report.instances.push(result)
      } finally {
        await fs.promises.rm(profile, { recursive: true, maxRetries: 8 })
        report.cleaned = !fs.existsSync(profile)
        assert.ok(report.cleaned)
      }
    }
    report.passed = true
  } catch (error) {
    report.error = error.stack
    throw error
  } finally {
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
  console.log(media ? 'PASS mirror media after cleanup' : 'PASS merged panes after cleanup')
}

verify().catch(error => { console.error(error); process.exitCode = 1 })
