import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { checkArchive } from './check-cli-notices.mjs'
import { checkInstalledPackage } from './lib/automation-package-check.mjs'
import { assertFileDigest, cliArchivePath } from './lib/cli-archive.mjs'

const { values } = parseArgs({ options: {
  'desktop-profile': { type: 'string' },
  'keep-archive': { type: 'boolean' },
} })
const desktopProfile = values['desktop-profile']
if (desktopProfile !== undefined && !path.isAbsolute(desktopProfile))
  throw Error('--desktop-profile requires the absolute profile path of a running desktop')
const npm = process.env.npm_execpath
if (!npm) throw Error('Run through npm: npm run check:automation-package')
const run = (cwd, args) => execFileSync(process.execPath, [npm, ...args, '--offline', '--ignore-scripts'],
  { cwd, encoding: 'utf8' })

async function installAndCheck(archive, audit, version) {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'plus-package-测试 '))
  try {
    const install = path.join(directory, 'install')
    await assertFileDigest(archive, audit.sha256)
    run(directory, ['install', '--prefix', install, archive, '--cache', path.join(directory, 'cache'), '--no-audit', '--no-fund'])
    return await checkInstalledPackage({ directory, install, files: audit.files, version, desktopProfile })
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
}

async function checkPackage(version, keepArchive) {
  const target = cliArchivePath(version)
  const parent = keepArchive ? path.resolve(path.dirname(target)) : tmpdir()
  if (keepArchive) {
    for (const directory of [path.dirname(parent), parent]) {
      await fs.mkdir(directory, { recursive: true })
      assert.ok((await fs.lstat(directory)).isDirectory(), 'Expected release directory: ' + directory)
    }
  }
  // Stage beside the destination so the verified file can be renamed without repacking it.
  const staging = await fs.mkdtemp(path.join(parent, '.plus-cli-'))
  try {
    const packed = JSON.parse(run('dist/cli', ['pack', '--json', '--pack-destination', staging]))
    assert.deepEqual(packed.map(item => item.filename), [path.basename(target)])
    const archive = path.join(staging, path.basename(target))
    const audit = await checkArchive(archive)
    assert.deepEqual(audit.missing, [])
    assert.deepEqual(audit.stale, [])
    const report = await installAndCheck(archive, audit, version)
    await assertFileDigest(archive, audit.sha256)
    if (keepArchive) {
      await fs.rename(archive, target)
      report.archive = target
    }
    return { ...report, sha256: audit.sha256 }
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}

const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'))
const report = await checkPackage(version, values['keep-archive'])
if (report.archive && process.env.GITHUB_OUTPUT) {
  await fs.appendFile(process.env.GITHUB_OUTPUT, 'sha256=' + report.sha256 + '\n')
}
console.log(JSON.stringify({ status: 'passed', ...report }))
