import fs from 'node:fs/promises'
import path from 'node:path'
import lockfile from 'proper-lockfile'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { readIosProvisioningMembers, validateIosProvisioning } from './ios-provisioning-resources.mjs'
import { buildUsbStream, usbStreamBuildInputs } from './build-ios-usb-stream.mjs'
import { buildIosCargoArtifact, iosCargoTarget as target } from './lib/ios-cargo.mjs'
import { iosUsbStreamNotices } from './ios-usb-stream-notices.mjs'
import { iosWdaNotices } from './ios-wda-notices.mjs'
const root=process.cwd(), cache=path.join(root,'build/ios-provisioning'), destination=path.join(root,'resources/ios-provisioning')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function run(file, args, env = process.env) {
  const result = spawnSync(file, args, { stdio: 'inherit', env })
  if (result.status !== 0) throw Error(`${path.basename(file)} failed`)
}
async function exists(file){return !!(await fs.stat(file).catch(()=>null))}
await fs.mkdir(cache, { recursive: true })
// WDA, Cargo and PyInstaller share this checkout's build directories. Allow
// for synchronous compiler calls that can delay the lock's update timer.
// proper-lockfile also releases on early exit or an uncaught build error.
const unlock = await lockfile.lock(cache, {
  lockfilePath: path.join(cache, 'build.lock'),
  stale: 60 * 60 * 1000,
  update: 10_000,
})
await fs.mkdir(destination, { recursive: true })
// A macOS CI job supplies this unsigned IPA to the Windows build from the same commit.
const python=process.env.IOS_PYTHON || 'python3'
const ipa=path.join(cache,'WDA.ipa')
if(process.env.IOS_WDA_IPA) {
 await fs.copyFile(process.env.IOS_WDA_IPA,ipa)
} else {
 const app=process.env.IOS_WDA_APP || path.join(root,'build/ios-wda/unsigned/Build/Products/Debug-iphoneos/WebDriverAgentRunner-Runner.app')
 // Xcode performs incremental compilation. An existing app alone does not
 // establish that it was built from the current source and ownership patches.
 if(!process.env.IOS_WDA_APP) {
  if(process.platform!=='darwin') throw Error('Supply IOS_WDA_IPA from the macOS unsigned-WDA build')
  run(process.execPath,['script/ios-wda.mjs','build','--unsigned',...(process.env.DEVELOPER_DIR?['--xcode',process.env.DEVELOPER_DIR]:[])])
 }
 run(python,['native/ios-device/package_wda.py',app,ipa])
}
// Validate the exact bytes consumed below, including externally supplied apps and IPAs.
run(python, ['native/ios-device/validate_ipa.py', ipa, '--require-branding'])
const sources=['LICENSES/MIT.txt','native/ios-sign/Cargo.toml','native/ios-sign/Cargo.lock','native/ios-device/device.py','native/ios-device/usb_services.py','native/ios-device/usb_rsd.py','native/ios-device/developer_lockdown.py','native/ios-device/rsd_session.py','native/ios-device/xpc_values.py','native/ios-device/xpc_transport.py','native/ios-device/ddi_mount.py','native/ios-device/ddi_images.py','native/ios-device/image_service.py','native/ios-device/ddi_ticket.py','native/ios-device/cryptex_service.py','native/ios-device/core_launch.py','native/ios-device/dtx_connection.py','native/ios-device/dtx_archive.py','native/ios-device/dtx_wire.py','native/ios-device/instruments.py','native/ios-device/trace_record.py','native/ios-device/workspace.py','native/ios-device/web_inspection.py','native/ios-device/requirements.lock','native/ios-device/ios-device.spec','native/ios-device/package_wda.py','native/ios-device/validate_ipa.py','native/ios-device/notices.py','script/build-ios-provisioning.mjs','script/ios-provisioning-resources.mjs','script/ios-wda.mjs','vendor/ios-wda/manifest.json','vendor/ios-wda/session-ownership.patch','vendor/ios-wda/LICENSE']
const inputDigest = createHash('sha256')
async function hashInput(file) {
  inputDigest.update(file).update('\0').update(hash(await fs.readFile(file)))
}
async function hashInputDirectory(directory, visit = hashInput) {
  const entries = await fs.readdir(directory, { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (entry.name === 'target' || entry.name === 'Cargo.lock') continue
    const file = directory + '/' + entry.name
    if (entry.isDirectory()) await hashInputDirectory(file, visit)
    else if (entry.isFile()) await visit(file)
    else throw Error(`Unexpected input type: ${file}`)
  }
}
// Keep in sync with kit.py. Cargo.lock omits the content of local crates.
async function signerInputs(base) {
  const inputs = {}
  const record = async file => {
    inputs[file.slice(base.length + 1)] = hash(await fs.readFile(file))
  }
  for (const name of ['Cargo.toml', 'Cargo.lock', 'LICENSE']) await record(base + '/' + name)
  for (const name of ['src', 'forks']) await hashInputDirectory(base + '/' + name, record)
  return inputs
}
const signerSources = await signerInputs('native/ios-sign')
inputDigest.update(JSON.stringify(signerSources))
if (signerSources.LICENSE !== hash(await fs.readFile('LICENSES/MIT.txt'))) {
  throw Error('The iOS signer LICENSE does not match LICENSES/MIT.txt')
}
// Both forks ship in the source kit. Review a CA change with its attribution
// before accepting a cached helper or a prepared release signer.
const rootCA = 'b0b1730ecbc7ff4505142c49f1295e6eda6bcaed7e2c68c5be91b5a11001f024'
const wwdrG3 = 'dcf21878c77f4198e4b4614f03d696d89c66c66008d4244e1b99161aac91601f'
const appleNotice = 'forks/APPLE-CERTIFICATES.txt'
for (const [file, digest] of Object.entries({
  'forks/apple-codesign-quick/assets/AppleIncRootCertificate.cer': rootCA,
  'forks/apple-codesign-quick/assets/AppleWWDRCAG3.cer': wwdrG3,
  'forks/isideload/src/assets/apple_root.cer': rootCA,
  'forks/isideload/src/assets/AppleWWDRCAG3.cer': wwdrG3,
  [appleNotice]: '847aa8f50bf8759b258151419bc5b7f79d80fc7fc201674693bf17da15aa1c1b',
})) {
  if (signerSources[file] !== digest) throw Error('Review the Apple certificate input: ' + file)
}
const appleText = await fs.readFile('native/ios-sign/' + appleNotice, 'utf8')
if (hash(appleText) !== signerSources[appleNotice]) throw Error('Apple certificate notice changed during build')
// Include all pinned notice bytes so a cache hit needs no Cargo invocation.
await hashInputDirectory('vendor/ios-usb-stream')
// Verify the reviewed WDA materials even on cache hits. Emit the same bytes.
const wda = await iosWdaNotices()
await hashInput('script/ios-wda-notices.mjs')
inputDigest.update(hash(wda.text))
for (const file of [...usbStreamBuildInputs, 'native/ios-device/usb_stream.py', 'script/ios-usb-stream-notices.mjs']) {
  await hashInput(file)
}

// The pinned registry supplements are also signer inputs. Verify the bytes
// before reusing a cache and emit those same bytes if a rebuild is needed.
const registry = 'registry+https://github.com/rust-lang/crates.io-index'
const noticeDir = 'vendor/ios-sign/registry'
const noticeManifest = await fs.readFile(path.join(noticeDir, 'manifest.json'))
inputDigest.update(hash(noticeManifest))
const supplements = new Map(Object.entries(JSON.parse(noticeManifest)))
// Cargo metadata v1 omits checksums. Match the canonical v4 package header
// as one unit so a checksum from a different lock entry cannot qualify.
const lockBytes = await fs.readFile('native/ios-sign/Cargo.lock')
const lock = lockBytes.toString('utf8').replaceAll('\r\n', '\n')
if (lock.includes('\nname = "plist-macro"\nversion = "0.1.6"\n')) {
  throw Error('plist-macro 0.1.6 has no verified MIT text or copyright notice')
}
const headers = new Set(lock.split(/^\[\[package\]\]\n/m).slice(1).map(entry => entry.split('\n', 4).join('\n')))
for (const [name, pin] of supplements) {
  const header = `name = "${name}"\nversion = "${pin.version}"\nsource = "${registry}"\nchecksum = "${pin.checksum}"`
  if (!headers.has(header)) throw Error(`Review the locked ${name} crate for signing notices`)
  pin.text = ''
  for (const [file, digest] of Object.entries(pin.files)) {
    const source = path.join(noticeDir, file)
    if (!/^[\w-][\w.-]*$/.test(file) || !(await fs.lstat(source)).isFile()) {
      throw Error(`Invalid signer notice file: ${file}`)
    }
    const bytes = await fs.readFile(source)
    if (!bytes.length || hash(bytes) !== digest) throw Error(`Signer notice checksum mismatch: ${file}`)
    if (file === 'Apache-2.0.txt') {
      pin.text += 'Apache-2.0 option (https://www.apache.org/licenses/LICENSE-2.0.txt)\n'
    }
    pin.text += bytes.toString('utf8') + '\n'
  }
  if (!pin.text.trim()) throw Error(`Missing signer notice for ${name}`)
}

const pending = new Set(supplements.keys())
async function registryNotice(pkg, dir) {
  const pin = supplements.get(pkg.name)
  if (!pin) return ''
  const error = `Review the bundled ${pkg.name} notice for the new Cargo source`
  if (!pending.delete(pkg.name) || pkg.source !== registry || pkg.version !== pin.version || pkg.license !== pin.license ||
      pkg.repository !== pin.repository || JSON.stringify(pkg.authors) !== JSON.stringify(pin.authors)) {
    throw Error(error)
  }
  const vcs = JSON.parse(await fs.readFile(path.join(dir, '.cargo_vcs_info.json'), 'utf8'))
  if (vcs.git?.sha1 !== pin.revision || vcs.git?.dirty || vcs.path_in_vcs !== pin.path) throw Error(error)
  const authors = pkg.authors.length ? `Cargo authors: ${pkg.authors.join(', ')}\n` : ''
  return `Upstream revision: ${pin.revision}\n` + authors + pin.text
}

const signerName = 'ios-sign' + (process.platform === 'win32' ? '.exe' : '')
const rootCrate = 'scrcpy-plus-ios-sign'
const host = `${process.platform}-${process.arch}`
const releaseDir = process.env.IOS_SIGN_RELEASE_DIR
// The release helper is compiled separately by script/ios-sign/kit.py.
// Do not attach the new dependency notices to a previously prepared binary.
const prepared = releaseDir ? await fs.readFile(path.join(releaseDir, signerName)) : null
if (prepared) {
  const info = JSON.parse(await fs.readFile(path.join(releaseDir, 'source/build-info.json'), 'utf8'))
  // Source and path dependency changes can leave Cargo.lock unchanged.
  if (!target || info?.target !== target) throw Error(`Prepared signer target does not match ${host}`)
  const git = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' })
  const head = git.stdout?.trim()
  if (git.status !== 0 || !head) throw Error('Cannot verify Git HEAD for prepared signer')
  if (info.sourceCommit !== head) throw Error('Prepared signer sourceCommit does not match Git HEAD')
  if (info.lockSha256 !== hash(lockBytes) || info.buildSignerSha256 !== hash(prepared)) {
    throw Error('Prepared signer does not match its build metadata and current Cargo.lock')
  }
  if (!isDeepStrictEqual(info.signerInputs, signerSources) ||
      !isDeepStrictEqual(info.signerInputs, await signerInputs(path.join(releaseDir, 'source')))) {
    throw Error('Prepared signer inputs differ from the source kit or current checkout')
  }
}
const stamp=hash(Buffer.concat([Buffer.from(process.platform+process.arch),inputDigest.digest(),...await Promise.all(sources.map(f=>fs.readFile(f))),await fs.readFile(ipa), ...(prepared ? [prepared] : [])]))
const old=await validateIosProvisioning(destination).catch(()=>undefined)
if (old?.stamp === stamp) {
  await unlock()
  console.log('iOS provisioning resources already current')
  process.exit(0)
}
// Snapshot the reported executable before running metadata, USB and Python
// tools. Another Cargo invocation can reuse the same target directory.
const signer = prepared ?? await fs.readFile(buildIosCargoArtifact({
  manifest: 'native/ios-sign/Cargo.toml', name: rootCrate, kind: 'bin', filename: 'scrcpy-plus-' + signerName,
}))
// Check all signer inputs before replacing any previously validated output.
const metadata=spawnSync('cargo',['metadata','--locked','--format-version','1','--manifest-path','native/ios-sign/Cargo.toml'],{encoding:'utf8',maxBuffer:16*1024*1024})
if(metadata.status!==0)throw Error('Cannot collect Rust dependency licenses')
let signerNotices = '\nRust signing component dependencies\n'
const localSigners = new Map([
  [rootCrate, ['0.1.0', 'MIT']],
  ['apple-codesign-quick', ['0.1.0', 'LGPL-2.1-or-later']],
  ['isideload', ['0.5.2', 'MIT']],
  ['scrcpy-plus-plist', ['0.1.0', 'MIT']],
])
for (const name of localSigners.keys()) {
  if (name === rootCrate || lock.includes(`\nname = "${name}"\n`)) pending.add(name)
}
for(const pkg of JSON.parse(metadata.stdout).packages) {
 signerNotices += `\n${pkg.name} ${pkg.version} — ${pkg.license || 'see included license'}\n${pkg.repository || ''}\n`
 const dir=path.dirname(pkg.manifest_path)
 if (localSigners.has(pkg.name)) {
   const expected = pending.delete(pkg.name)
   const [version, license] = localSigners.get(pkg.name)
   const localDirectory = pkg.name === rootCrate
     ? path.resolve('native/ios-sign')
     : path.resolve('native/ios-sign/forks', pkg.name)
   if ((pkg.name === rootCrate && !expected) || pkg.source !== null || pkg.version !== version || pkg.license !== license ||
       await fs.realpath(dir) !== await fs.realpath(localDirectory)) {
     throw Error(`Review the bundled ${pkg.name} license for the new Cargo source`)
   }
 }
 const supplement = await registryNotice(pkg, dir)
 signerNotices += supplement
 let hasLicense = false
 let hasLocalLicense = false
 for (const file of await fs.readdir(dir)) {
   if (!/^(LICENSE|COPYING|NOTICE)/i.test(file)) continue
   const source = path.join(dir, file)
   if (!(await fs.stat(source)).isFile()) continue
   const text = await fs.readFile(source, 'utf8')
   if (file === 'LICENSE' && text.trim()) hasLocalLicense = true
   if (!/^NOTICE/i.test(file) && text.trim()) hasLicense = true
   signerNotices += text + '\n'
 }
 if ((localSigners.has(pkg.name) && !hasLocalLicense) ||
     (!supplement && !hasLicense && pkg.source?.startsWith('registry+'))) {
   throw Error(`Missing signer notice for ${pkg.name} ${pkg.version}`)
 }
}
if (pending.size) throw Error('Missing Cargo packages for signer notices: ' + [...pending].join(', '))

const stage = await fs.mkdtemp(path.join(cache, 'publish-'))
const output = path.join(stage, 'next')
const previous = path.join(stage, 'previous')
let displaced = false
try {
  // Another checkout can reuse Cargo's target directory while notices and
  // Python dependencies are prepared. Freeze a private copy with the ABI name.
  const cargoLibrary = buildUsbStream()
  const usbStreamLibrary = path.join(stage, path.basename(cargoLibrary))
  await fs.copyFile(cargoLibrary, usbStreamLibrary)
  const usbStreamNotices = await iosUsbStreamNotices(target)
  const venv = path.join(cache, 'venv')
  const vpy = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  if (!await exists(vpy)) run(python, ['-m', 'venv', venv])
  run(vpy, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'native/ios-device/requirements.lock'])
  run(vpy, ['-m', 'PyInstaller', '--noconfirm', '--clean', '--distpath', path.join(cache, 'frozen'),
    '--workpath', path.join(cache, 'pyinstaller'), 'native/ios-device/ios-device.spec'],
    { ...process.env, IOS_USB_STREAM_LIBRARY: usbStreamLibrary })

  await fs.mkdir(output)
  await fs.cp(path.join(cache,'frozen/ios-device'),path.join(output,'device'),{recursive:true,verbatimSymlinks:true})
  await fs.writeFile(path.join(output, signerName), signer, { mode: 0o755 })
  await fs.copyFile(ipa,path.join(output,'WDA.ipa'))
  run(vpy,['native/ios-device/notices.py',path.join(output,'THIRD_PARTY_NOTICES.txt')])
  let notices='\nScrcpy Plus USB services (usb_services.py, usb_rsd.py, usb_stream.py, developer_lockdown.py, rsd_session.py, xpc_values.py, xpc_transport.py, ddi_mount.py, ddi_images.py, image_service.py, ddi_ticket.py, cryptex_service.py, trace_record.py, web_inspection.py, instruments.py, core_launch.py, dtx_connection.py, dtx_archive.py, dtx_wire.py)\n'+await fs.readFile('LICENSES/MIT.txt','utf8')
  notices += usbStreamNotices + '\n' + appleText + signerNotices
  notices += wda.text
  await fs.appendFile(path.join(output,'THIRD_PARTY_NOTICES.txt'),notices)
  const entries=await readIosProvisioningMembers(output)
  await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({version:1,platform:process.platform,arch:process.arch,stamp,wdaCommit:wda.commit,files:entries},null,2)+'\n')
  await validateIosProvisioning(output)
  await fs.rename(destination, previous)
  displaced = true
  await fs.rename(output, destination)
  displaced = false
} finally {
  // If rollback itself fails, keep the previous tree in the staging directory.
  if (displaced) await fs.rename(previous, destination)
  await fs.rm(stage, { recursive: true, force: true })
}
await unlock()
console.log('Built self-contained iOS signing and device helpers')
