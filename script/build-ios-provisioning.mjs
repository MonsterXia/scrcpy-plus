import fs from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readIosProvisioningMembers, validateIosProvisioning } from './ios-provisioning-resources.mjs'
const root=process.cwd(), cache=path.join(root,'build/ios-provisioning'), output=path.join(root,'resources/ios-provisioning')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function run(file,args) { const result=spawnSync(file,args,{stdio:'inherit',env:process.env}); if(result.status!==0) throw Error(`${path.basename(file)} failed`) }
async function exists(file){return !!(await fs.stat(file).catch(()=>null))}
await fs.mkdir(cache,{recursive:true}); await fs.mkdir(output,{recursive:true})
// A macOS CI job supplies this unsigned IPA to the Windows build from the same commit.
const python=process.env.IOS_PYTHON || 'python3'
const ipa=path.join(cache,'WDA.ipa')
if(process.env.IOS_WDA_IPA) {
 run(python,['native/ios-device/validate_ipa.py',process.env.IOS_WDA_IPA])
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
const sources=['LICENSES/MIT.txt','native/ios-sign/Cargo.toml','native/ios-sign/Cargo.lock','native/ios-sign/src/main.rs','native/ios-device/device.py','native/ios-device/usb_services.py','native/ios-device/usb_rsd.py','native/ios-device/developer_lockdown.py','native/ios-device/rsd_session.py','native/ios-device/core_launch.py','native/ios-device/dtx_connection.py','native/ios-device/dtx_archive.py','native/ios-device/dtx_wire.py','native/ios-device/instruments.py','native/ios-device/trace_record.py','native/ios-device/workspace.py','native/ios-device/web_inspection.py','native/ios-device/requirements.lock','native/ios-device/ios-device.spec','native/ios-device/package_wda.py','native/ios-device/validate_ipa.py','native/ios-device/notices.py','script/build-ios-provisioning.mjs','script/ios-provisioning-resources.mjs','script/ios-wda.mjs','vendor/ios-wda/manifest.json','vendor/ios-wda/session-ownership.patch','vendor/ios-wda/LICENSE']
// Cargo path dependencies have no registry checksum in the lockfile.
const forkDigest = createHash('sha256')
async function hashForkDirectory(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (entry.name === 'target' || entry.name === 'Cargo.lock') continue
    const file = directory + '/' + entry.name
    if (entry.isDirectory()) await hashForkDirectory(file)
    else if (entry.isFile()) forkDigest.update(file).update('\0').update(hash(await fs.readFile(file)))
  }
}
await hashForkDirectory('native/ios-sign/forks')
const signerName = 'ios-sign' + (process.platform === 'win32' ? '.exe' : '')
const releaseDir = process.env.IOS_SIGN_RELEASE_DIR
const signerPath = releaseDir ? path.join(releaseDir, signerName) : path.join(root, 'native/ios-sign/target/release', 'scrcpy-plus-' + signerName)
const stamp=hash(Buffer.concat([Buffer.from(process.platform+process.arch),forkDigest.digest(),...await Promise.all(sources.map(f=>fs.readFile(f))),await fs.readFile(ipa), ...(releaseDir ? [await fs.readFile(signerPath)] : [])]))
const old=await validateIosProvisioning(output).catch(()=>undefined)
if(old?.stamp===stamp){console.log('iOS provisioning resources already current');process.exit(0)}
if (!releaseDir) run('cargo',['build','--release','--locked','--manifest-path','native/ios-sign/Cargo.toml'])
const venv=path.join(cache,'venv'), vpy=path.join(venv,process.platform==='win32'?'Scripts/python.exe':'bin/python')
if(!await exists(vpy))run(python,['-m','venv',venv])
run(vpy,['-m','pip','install','--disable-pip-version-check','-r','native/ios-device/requirements.lock'])
run(vpy,['-m','PyInstaller','--noconfirm','--clean','--distpath',path.join(cache,'frozen'),'--workpath',path.join(cache,'pyinstaller'),'native/ios-device/ios-device.spec'])
await fs.rm(output,{recursive:true,force:true}); await fs.mkdir(output,{recursive:true})
await fs.cp(path.join(cache,'frozen/ios-device'),path.join(output,'device'),{recursive:true,verbatimSymlinks:true})
await fs.copyFile(signerPath,path.join(output,signerName))
await fs.copyFile(ipa,path.join(output,'WDA.ipa'))
run(vpy,['native/ios-device/notices.py',path.join(output,'THIRD_PARTY_NOTICES.txt')])
const metadata=spawnSync('cargo',['metadata','--locked','--format-version','1','--manifest-path','native/ios-sign/Cargo.toml'],{encoding:'utf8',maxBuffer:16*1024*1024})
if(metadata.status!==0)throw Error('Cannot collect Rust dependency licenses')
let notices='\nScrcpy Plus USB services (usb_services.py, usb_rsd.py, developer_lockdown.py, rsd_session.py, trace_record.py, web_inspection.py, instruments.py, core_launch.py, dtx_connection.py, dtx_archive.py, dtx_wire.py)\n'+await fs.readFile('LICENSES/MIT.txt','utf8')
notices+='\nRust signing component dependencies\n'
for(const pkg of JSON.parse(metadata.stdout).packages) {
 notices+=`\n${pkg.name} ${pkg.version} — ${pkg.license || 'see included license'}\n${pkg.repository || ''}\n`
 const dir=path.dirname(pkg.manifest_path)
 if (pkg.name === 'isideload' || pkg.name === 'apple-codesign-quick') {
   const signingLibrary = pkg.name === 'apple-codesign-quick'
   const version = signingLibrary ? '0.1.0' : '0.5.2'
   const license = signingLibrary ? 'LGPL-2.1-or-later' : 'MIT'
   const localDirectory = path.resolve('native/ios-sign/forks', pkg.name)
   if (pkg.source !== null || pkg.version !== version || pkg.license !== license ||
       await fs.realpath(dir) !== await fs.realpath(localDirectory)) {
     throw Error(`Review the bundled ${pkg.name} license for the new Cargo source`)
   }
   await fs.access(path.join(dir, 'LICENSE'))
 }
 for(const f of await fs.readdir(dir))if(/^(LICENSE|COPYING|NOTICE)/i.test(f)&&(await fs.stat(path.join(dir,f))).isFile())notices+=(await fs.readFile(path.join(dir,f),'utf8'))+'\n'
}
notices+='\nWDA\n'+await fs.readFile('vendor/ios-wda/LICENSE','utf8')
await fs.appendFile(path.join(output,'THIRD_PARTY_NOTICES.txt'),notices)
const entries=await readIosProvisioningMembers(output)
await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({version:1,platform:process.platform,arch:process.arch,stamp,wdaCommit:JSON.parse(await fs.readFile('vendor/ios-wda/manifest.json','utf8')).commit,files:entries},null,2)+'\n')
console.log('Built self-contained iOS signing and device helpers')
