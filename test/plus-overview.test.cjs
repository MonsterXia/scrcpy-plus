const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), vm = require('node:vm')
const { transformSync } = require('esbuild')
function load(extra = {}) {
 const globals = {Buffer, AbortController, AbortSignal, setTimeout, clearTimeout, ...extra}
 function source(name, dependencies = {}) {
   const module = {exports: {}}
   const code = transformSync(fs.readFileSync(`src/main/lib/devices/${name}.ts`, 'utf8'), {loader:'ts', format:'cjs'}).code
   vm.runInNewContext(code, {module, exports:module.exports, require:id => dependencies[id] || require(id), ...globals})
   return module.exports
 }
 return source('androidOverview', {'./androidShell':source('androidShell')})
}
const fixture = {'getprop':'[ro.product.model]: [Pixel 9]\n[ro.product.brand]: [Google]\n[ro.build.version.release]: [16]\n[ro.build.version.sdk]: [36]\n[ro.product.cpu.abilist]: [arm64-v8a]\n[ro.soc.model]: [Tensor]\n[ro.serialno]: [test]', 'uname -r':'6.1.0\n','wm size':'Physical size: 1080x2400\nOverride size: 720x1600','cat /proc/meminfo':'MemTotal: 8192000 kB'}
test('Android overview reads bounded fixed commands, parses metadata and closes only shell sockets', async () => {
 const { readAndroidOverview } = load(); const commands = [], killed = []
 const adb = {subprocess:{noneProtocol:{spawn:async command=>{commands.push(command);return {output: new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(fixture[command]));c.close()}}),exited:Promise.resolve(),kill:()=>killed.push(command)}}}}}
 const info = await readAndroidOverview(adb)
 assert.deepEqual(commands,Object.keys(fixture)); assert.equal(killed.length,4)
 assert.equal(info.name,'Pixel 9');assert.equal(info.osVersion,'Android 16 (API 36)');assert.equal(info.physicalResolution,'1080x2400');assert.equal(info.memTotal,8388608000)
 assert.equal(info.brand,'Google')
})
test('Android overview can identify a manufacturer when the brand field is empty', async () => {
 const {readAndroidOverview} = load()
 const adb = {subprocess:{noneProtocol:{spawn: async command => ({
   output: new ReadableStream({start(c) {
     c.enqueue(Buffer.from(command === 'getprop' ? '[ro.product.brand]: []\n[ro.product.manufacturer]: [HUAWEI]' : fixture[command]))
     c.close()
   }}), exited: Promise.resolve(), kill() {},
 })}}}
 assert.equal((await readAndroidOverview(adb)).brand, 'HUAWEI')
})
test('Android overview command timeout aborts shell and preserves the shared ADB transport', async () => {
 const timeout = new AbortController()
 const { readAndroidOverview } = load({ AbortSignal: { timeout: () => timeout.signal } })
 let killed = 0, cancelled = 0
 const started = Promise.withResolvers()
 const adb = { subprocess: { noneProtocol: { spawn: async () => ({
   output: new ReadableStream({ pull() { started.resolve() }, cancel() { cancelled++ } }, { highWaterMark: 0 }),
   exited: Promise.resolve(), kill() { killed++ },
 }) } } }
 const overview = readAndroidOverview(adb)
 await started.promise
 timeout.abort(new Error('timed out'))
 await assert.rejects(overview, /timed out/)
 await new Promise(setImmediate)
 assert.equal(cancelled, 1); assert.equal(killed, 1)
})
