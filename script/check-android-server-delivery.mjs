import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { extract } from '@electron-internal/extract-zip'
import { inspectAndroidServer, sha256, verifyRebuild } from './lib/android-server-delivery.mjs'

const vendor = 'vendor/scrcpy-server'
const digest = file => sha256(fs.readFileSync(file))
const fingerprint = files => sha256(JSON.stringify(files))
const upstreamTree = '3b2e355ffcab2fa8ebe8382c1b8287066511e749b514462ba111bad84f7ff739'
const vendorTree = '1b284ebc72bbdda5f1d5749a07742c06351510f5ca473acb23efba124ad488a2'

// Git archive and the working copy may have different executable bits on Windows.
// Hash the sorted POSIX paths and exact contents of all regular files.
export function inventory(directory) {
  assert.ok(fs.lstatSync(directory).isDirectory(), 'Expected server directory')
  const files = []
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(file)
      else {
        assert.ok(entry.isFile(), 'Expected regular server file: ' + file)
        files.push(path.relative(directory, file).split(path.sep).join('/'))
      }
    }
  }
  visit(directory)
  return Object.fromEntries(files.sort().map(name => [name, digest(path.join(directory, name))]))
}

export function checkVendorTree(files) {
  assert.equal(fingerprint(files), vendorTree, 'Unexpected patched server')
}

// Derive the list from the replay, independently of the attribution in the ASAR.
export function checkChangeNotices(directory, { before, after, changed }) {
  const attribution = fs.readFileSync(path.join(directory, 'ATTRIBUTION.txt'), 'utf8')
  const listed = attribution.split('\n').filter(line => line.startsWith('  server/'))
  const notices = {}
  for (const name of changed) {
    assert.ok(Object.hasOwn(after, name), 'Review removed Android source: ' + name)
    const action = Object.hasOwn(before, name) ? 'Modified' : 'Added'
    const [first, marker] = fs.readFileSync(path.join(directory, 'server', name), 'utf8').split('\n', 2)
    const comment = first.startsWith('#!') ? '# ' : '// '
    assert.ok(marker?.startsWith(comment + action + ' by Scrcpy Plus to ') && marker.endsWith('.'),
      'Missing Android change notice: ' + name)
    notices[name] = marker.slice(comment.length)
  }
  assert.deepEqual(listed.sort(), changed.map(name => '  server/' + name), 'Unexpected Android attribution paths')
  return notices
}

export function checkUpstream(original, installed) {
  // Installation checks already bind the packaged bytes to the pinned 3.3.3 LICENSE.
  const upstreamLicenseSha256 = digest(path.join(original, 'LICENSE'))
  const licenseIdentical = upstreamLicenseSha256 === installed.licenseSha256
  assert.ok(licenseIdentical, 'Upstream and packaged scrcpy-server LICENSE differ')
  assert.equal(fingerprint(inventory(path.join(original, 'server'))), upstreamTree, 'Unexpected upstream server')
  return { upstreamLicenseSha256, licenseIdentical }
}

export function replayServerPatch(root) {
  const original = path.join(root, 'upstream/server')
  const candidate = path.join(root, 'candidate/server')
  const before = inventory(original)
  const after = inventory(candidate)
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(name => before[name] !== after[name]).sort()
  // Keep git apply independent of a surrounding checkout, including release/ inside this repo.
  // Git for Windows accepts /dev/null here, but rejects Node's Win32 device path.
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: root, GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1' }
  const git = ['-c', 'core.autocrlf=false']
  const diff = spawnSync('git', [
    ...git, 'diff', '--no-index', '--no-prefix', '--binary', '--full-index', '--no-renames',
    '--no-ext-diff', '--no-textconv', '--', 'upstream/server', 'candidate/server',
  ], { cwd: root, env })
  if (diff.error) throw diff.error
  assert.equal(diff.status, 1, 'Expected a server patch: ' + diff.stderr)
  const patch = path.join(root, 'server.patch')
  fs.writeFileSync(patch, diff.stdout, { flag: 'wx' })
  const target = path.join(root, 'rebuild', vendor)
  fs.cpSync(original, path.join(target, 'server'), { recursive: true })
  execFileSync('git', [...git, 'apply', '--whitespace=nowarn', patch], { cwd: target, env })
  assert.deepEqual(inventory(path.join(target, 'server')), after, 'Incomplete Android patch replay')
  return { before, after, changed, patchSha256: digest(patch) }
}

function toolchain(sdk, tools, platform) {
  const sdkFiles = [
    'build-tools/' + tools + (process.platform === 'win32' ? '/aidl.exe' : '/aidl'),
    'build-tools/' + tools + '/core-lambda-stubs.jar', 'build-tools/' + tools + '/lib/d8.jar',
    'platforms/android-' + platform + '/android.jar', 'platforms/android-' + platform + '/framework.aidl',
  ]
  const version = name => execFileSync(process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : ''))
    : name, ['--version'], { encoding: 'utf8' }).trim()
  return {
    host: process.platform, arch: process.arch, node: process.version,
    java: version('java'), javac: version('javac'), tools, platform,
    sdkFiles: Object.fromEntries(sdkFiles.map(name => [name, digest(path.join(sdk, name))])),
  }
}

async function audit(resources, upstream, root) {
  const installed = await inspectAndroidServer(resources)
  const zip = path.join(root, 'source.zip')
  execFileSync('git', ['--no-replace-objects', '-C', upstream, '-c', 'core.autocrlf=false', 'archive', '--format=zip',
    '--output=' + zip, installed.source.commit, 'server', 'LICENSE'])
  const original = path.join(root, 'upstream')
  await extract(zip, { dir: original })
  fs.unlinkSync(zip)
  const { upstreamLicenseSha256, licenseIdentical } = checkUpstream(original, installed)
  const candidate = path.join(root, 'candidate')
  fs.cpSync(path.join(vendor, 'server'), path.join(candidate, 'server'), { recursive: true })
  const patch = replayServerPatch(root)
  checkVendorTree(patch.after)
  fs.rmSync(candidate, { recursive: true })

  // Use the repository's real build entry point in a fresh, self-contained source tree.
  const rebuild = path.join(root, 'rebuild')
  const inputs = ['script/build-platform-backends.mjs', 'script/lib/android-server-build.mjs',
    vendor + '/SOURCE.json', vendor + '/LICENSE', vendor + '/ATTRIBUTION.txt']
  for (const file of inputs) fs.cpSync(file, path.join(rebuild, file))
  const changeNotices = checkChangeNotices(path.join(rebuild, vendor), patch)
  const sdk = path.resolve(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
    path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk'))
  const compiler = toolchain(sdk, process.env.ANDROID_BUILD_TOOLS || '35.0.0', process.env.ANDROID_PLATFORM || '35')
  execFileSync(process.execPath, ['script/build-platform-backends.mjs'], {
    cwd: rebuild, env: { ...process.env, ANDROID_HOME: sdk }, stdio: ['ignore', 'inherit', 'inherit'],
  })
  const rebuilt = fs.readFileSync(path.join(rebuild, 'resources/android/scrcpy-server'))
  const inputDigests = Object.fromEntries(inputs.map(file => [file, digest(path.join(rebuild, file))]))
  assert.equal(inputDigests[vendor + '/LICENSE'], upstreamLicenseSha256, 'Unexpected rebuild LICENSE')
  assert.equal(inputDigests[vendor + '/ATTRIBUTION.txt'], installed.attributionSha256, 'Unexpected rebuild ATTRIBUTION.txt')
  assert.equal(digest(path.join(rebuild, 'resources/android/LICENSE')), upstreamLicenseSha256, 'Unexpected rebuilt Android LICENSE')
  return {
    installed, asarSha256: digest(path.join(resources, 'app.asar')),
    upstreamLicenseSha256, licenseIdentical,
    upstreamTree, vendorTree, patch, changeNotices, compiler, inputs: inputDigests,
    rebuiltSha256: verifyRebuild(installed.android, rebuilt),
  }
}

if (import.meta.main) {
  const [resources, upstream, output] = process.argv.slice(2)
  assert.ok(resources && upstream && output,
    'Usage: node script/check-android-server-delivery.mjs <resources> <upstream-git> <existing-output-directory>')
  const root = fs.mkdtempSync(path.join(fs.realpathSync(output), 'android-server-'))
  try {
    const result = await audit(resources, upstream, root)
    const report = path.join(root, 'verified.json')
    fs.writeFileSync(report, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
    console.log('Reproduced scrcpy-server SHA-256 ' + result.rebuiltSha256)
    console.log('Android server evidence: ' + report)
  } catch (error) {
    fs.rmSync(root, { recursive: true, force: true })
    throw error
  }
}
