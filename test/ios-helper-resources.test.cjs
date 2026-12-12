const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto')
const vm = require('node:vm')
const { transformSync } = require('esbuild')
const load=require('./helpers/load-ios.cjs')
const {IosHelper}=load('src/main/lib/ios-provisioning/helper.ts',{'../devices/ios-wda':{WdaClient:class {}}})
const libraries = { darwin: 'libios_usb_stream.dylib', win32: 'ios_usb_stream.dll' }

// Exercise both release layouts even when the test runner is Linux. Keep the
// host filesystem and path implementation, isolating the target in this VM.
async function validator(platform, arch) {
  const source = await fs.readFile(require.resolve('../script/ios-provisioning-resources.mjs'), 'utf8')
  const module = { exports: {} }
  vm.runInNewContext(transformSync(source, { format: 'cjs' }).code, {
    module, exports: module.exports, require, process: { platform, arch },
  })
  return module.exports
}

for (const [platform, arch] of [['darwin', 'arm64'], ['win32', 'x64']]) {
  test(`${platform} requires the USB stream library directly under device/_internal before and after signing`, async t => {
    const { readIosProvisioningMembers, validateIosProvisioning } = await validator(platform, arch)
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ios stream resources-'))
    t.after(() => fs.rm(root, { recursive: true, force: true }))
    const internal = path.join(root, 'device', '_internal')
    const library = path.join(internal, libraries[platform])
    const suffix = platform === 'win32' ? '.exe' : ''
    await fs.mkdir(internal, { recursive: true })
    for (const file of ['ios-sign' + suffix, 'device/ios-device' + suffix, 'device/_internal/base_library.zip',
      'WDA.ipa', 'THIRD_PARTY_NOTICES.txt']) {
      await fs.writeFile(path.join(root, file), 'fixture')
    }
    async function snapshot() {
      const files = await readIosProvisioningMembers(root)
      await fs.writeFile(path.join(root, 'manifest.json'), JSON.stringify({ version: 1, platform, arch, files }))
    }
    async function rejectBoth(pattern) {
      for (const verifyNative of [true, false]) {
        await assert.rejects(validateIosProvisioning(root, { verifyNative }), pattern)
      }
    }

    // A self-consistent manifest can still omit the library or contain an empty file.
    await snapshot()
    await rejectBoth(/resources incomplete/)
    await fs.writeFile(library, '')
    await snapshot()
    await rejectBoth(/Invalid iOS helper library/)

    await fs.writeFile(library, 'native')
    await snapshot()
    await validateIosProvisioning(root)
    await fs.writeFile(library, 're-signed')
    await assert.rejects(validateIosProvisioning(root), /integrity failed/)
    await validateIosProvisioning(root, { verifyNative: false })
    await fs.truncate(library)
    await assert.rejects(validateIosProvisioning(root, { verifyNative: false }), /Invalid iOS helper library/)
    await fs.unlink(library)
    await rejectBoth(/Missing iOS helper member/)

    // Neither a library for the other OS nor a nested copy is at the path ctypes uses.
    await fs.mkdir(path.join(internal, '_internal'))
    await fs.writeFile(path.join(internal, libraries[platform === 'win32' ? 'darwin' : 'win32']), 'other OS')
    await fs.writeFile(path.join(internal, '_internal', libraries[platform]), 'nested')
    await snapshot()
    await rejectBoth(/resources incomplete/)

    await fs.mkdir(library)
    await snapshot()
    await rejectBoth(/resources incomplete/)
    await fs.rmdir(library)
    if (process.platform !== 'win32') {
      await fs.symlink(path.join('_internal', libraries[platform]), library)
      await snapshot()
      await rejectBoth(/resources incomplete/)
    }
  })
}

// Frozen Python's transitive metadata exceeds 5,000 files. A lower runtime
// limit than the packaging validator must fail this real-filesystem fixture.
test('packaging and runtime accept a complete frozen helper with more than 5000 resources',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ios-resources-test-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 await fs.mkdir(path.join(root,'device'))
 const suffix=process.platform==='win32'?'.exe':''
 const names=['ios-sign'+suffix,'device/ios-device'+suffix,'WDA.ipa','THIRD_PARTY_NOTICES.txt',...Array.from({length:5100},(_,i)=>`device/metadata-${i}`)]
 if (libraries[process.platform]) {
   await fs.mkdir(path.join(root, 'device', '_internal'))
   names.push('device/_internal/' + libraries[process.platform])
 }
 const contents='fixture',sha256=createHash('sha256').update(contents).digest('hex')
 for(let i=0;i<names.length;i+=100)await Promise.all(names.slice(i,i+100).map(n=>fs.writeFile(path.join(root,n),contents)))
 const manifest={version:1,platform:process.platform,arch:process.arch,files:names.map(file=>({file,sha256}))}
 await fs.writeFile(path.join(root,'manifest.json'),JSON.stringify(manifest))
 const {validateIosProvisioning}=await import('../script/ios-provisioning-resources.mjs')
 await validateIosProvisioning(root)
 await new IosHelper(root,'a'.repeat(64),false).verify()
 await fs.writeFile(path.join(root,'WDA.ipa'),'tampered')
 await assert.rejects(new IosHelper(root,'a'.repeat(64),false).verify(),/helper-unavailable/)
 manifest.files=Array.from({length:20001},()=>manifest.files[0])
 await fs.writeFile(path.join(root,'manifest.json'),JSON.stringify(manifest))
 await assert.rejects(validateIosProvisioning(root),/iOS helper platform mismatch/)
 await assert.rejects(new IosHelper(root,'a'.repeat(64),false).verify(),/helper-unavailable/)
})
