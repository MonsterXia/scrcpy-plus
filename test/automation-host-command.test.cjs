const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const load=require('./helpers/load-automation.cjs'),{spawn, execFile}=require('node:child_process')
const { EventEmitter, once } = require('node:events')
const { renameSync } = require('node:fs')
const { PassThrough } = require('node:stream')
const { setTimeout: delay } = require('node:timers/promises')
const host=()=>load('src/main/lib/hdc/hostCommand.ts',{'node:child_process':{spawn:(bin,args,options)=>spawn(process.execPath,[bin,...args],options)}})
const context=()=>({clientId:'test',deadline:Date.now()+1000,signal:new AbortController().signal})
async function fixture(t,body){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'plus-hdc-host-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'fake hdc tool');await fs.writeFile(file,'#!'+process.execPath+'\n'+body,{mode:0o700});return file}
test('HDC host command preserves argv boundaries and explicit target/server without a shell',async t=>{
 const file=await fixture(t,'process.stdout.write(JSON.stringify(process.argv.slice(2)))');const {runHostCommand}=host()
 const result=await runHostCommand({bin:file,host:'127.0.0.1',port:18710},'device-1',['install','-r','/tmp/中文 x;$(not-executed).hap'],context())
 assert.deepEqual(JSON.parse(result),['-s','127.0.0.1:18710','-t','device-1','install','-r','/tmp/中文 x;$(not-executed).hap'])
})

test('Windows HDC .cmd wrapper receives the exact snapshot endpoint and argv', { skip: process.platform !== 'win32' }, async t => {
 const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'plus wrapper & fixture-'))
 t.after(() => fs.rm(dir, { recursive: true, force: true }))
 const wrapper = path.join(dir, 'custom hdc & tool.cmd')
 await fs.writeFile(path.join(dir, 'argv probe.cjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
 await fs.writeFile(wrapper, `@echo off\r\n@setlocal DisableDelayedExpansion\r\n@"${process.execPath}" "%~dp0argv probe.cjs" %*\r\n`)
 const { runHostCommand } = load('src/main/lib/hdc/hostCommand.ts')
 const remote = '/data/local/tmp/image & (capture).jpeg'
 const destination = path.join(dir, 'result & (final) ^ ! %SYSTEMDRIVE%.jpeg')
 const request = { ...context(), deadline: Date.now() + 5000 }
 const result = await runHostCommand({ bin: wrapper, host: '127.0.0.1', port: 18742 }, 'fixture target & (USB)',
  ['file', 'recv', remote, destination], request)
 assert.deepEqual(JSON.parse(result), ['-s', '127.0.0.1:18742', '-t', 'fixture target & (USB)', 'file', 'recv', remote, destination])
})

// taskkill puts the target and its parent on the same line. A parent PID in
// another process's error is not a failure to terminate the parent itself.
function onlyWrapperFailed({ stdout, stderr }, foreground, wrapper, caller) {
 const rows = report => report.split(/\r?\n/).map(line => line.match(/\d+/g)?.map(Number)).filter(Boolean)
 const stopped = rows(stdout)
 const failed = rows(stderr)
 return failed.length === 1 && failed[0].length === 2 && failed[0][0] === wrapper && failed[0][1] === caller &&
  stopped.some(([pid, parent]) => pid === foreground && parent === wrapper) &&
  !stopped.some(([pid]) => pid === wrapper)
}

test('a taskkill failure mentioning the wrapper only as a parent is not a wrapper failure', () => {
 const child = 'PID 13 (parent PID 12)'
 const root = 'PID 12 (parent PID 11)'
 const other = 'PID 14 (parent PID 12)'
 assert.equal(onlyWrapperFailed({ stdout: child + '\r\n' + other, stderr: root }, 13, 12, 11), true)
 assert.equal(onlyWrapperFailed({ stdout: child + '\r\n' + root, stderr: other }, 13, 12, 11), false)
 assert.equal(onlyWrapperFailed({ stdout: child, stderr: other }, 13, 12, 11), false)
 assert.equal(onlyWrapperFailed({ stdout: child, stderr: root + '\r\n' + other }, 13, 12, 11), false)
})

test('abort terminates the foreground child of a Windows HDC .cmd wrapper before returning', {
 skip: process.platform !== 'win32', timeout: 20_000,
}, async t => {
 const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'plus foreground wrapper '))
 t.after(() => fs.rm(dir, { recursive: true, force: true }))
 const wrapper = path.join(dir, 'foreground hdc.cmd')
 const started = path.join(dir, 'started.pid')
 const release = path.join(dir, 'allow-write')
 const output = path.join(dir, 'capture.jpeg')
 const workerDir = path.join(dir, 'worker')
 await fs.mkdir(workerDir)
 // Only this child holds the directory as its Windows working directory.
 // A process that later receives its PID cannot keep the directory busy.
 function workerActive() {
  try { renameSync(workerDir, path.join(dir, 'released')); return false }
  catch (error) {
   if (error.code !== 'EBUSY') throw error
   return true
  }
 }
 await fs.writeFile(wrapper, `@echo off\r\n@"${process.execPath}" "%~dp0foreground child.cjs" %*\r\n`)
 await fs.writeFile(path.join(dir, 'foreground child.cjs'), `
const fs = require('node:fs')
const path = require('node:path')
const output = process.argv.at(-1)
const release = path.join(__dirname, 'allow-write')
process.chdir(path.join(__dirname, 'worker'))
fs.writeFileSync(path.join(__dirname, 'pid.tmp'), String(process.pid))
fs.renameSync(path.join(__dirname, 'pid.tmp'), path.join(__dirname, 'started.pid'))
const deadline = setTimeout(() => process.exit(2), 15_000)
const waiting = setInterval(() => {
 if (!fs.existsSync(release)) return
 fs.writeFileSync(output, 'late write')
 clearInterval(waiting)
 clearTimeout(deadline)
}, 10)
`)
 const sibling = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
 const siblingClosed = once(sibling, 'close')
 void siblingClosed.catch(() => {})
 t.after(async () => { sibling.kill(); await siblingClosed })
 async function waitForFile(file) {
  const deadline = Date.now() + 4000
  do {
   try { return await fs.readFile(file, 'utf8') }
   catch (error) { if (error.code !== 'ENOENT') throw error }
   await delay(10)
  } while (Date.now() < deadline)
  assert.fail(`Fixture did not write ${path.basename(file)}`)
 }
 const controller = new AbortController()
 const transferStates = []
 // Observe the real OS result independently of the error returned by the HDC client.
 let wrapperProcess, tree
 const { runHostCommand } = load('src/main/lib/hdc/hostCommand.ts', {
  'cross-spawn': (...args) => (wrapperProcess = require('cross-spawn')(...args)),
  'node:child_process': {
   spawn,
   execFile(file, args, options, complete) {
    return execFile(file, args, options, (failure, stdout, stderr) => {
     tree = { file, args, failure, stdout, stderr }
     complete(failure, stdout, stderr)
    })
   },
  },
 })
 const pending = runHostCommand({ bin: wrapper, host: '127.0.0.1', port: 18742 }, 'fixture',
  ['file', 'recv', '/data/local/tmp/fixture.jpeg', output], {
   ...context(), deadline: Date.now() + 15_000, signal: controller.signal,
   reportSnapshotTransfer: active => transferStates.push(active),
  })
 const stopped = pending.then(() => null, error => error)
 let pid, error
 try {
  pid = Number(await waitForFile(started))
  assert.ok(Number.isSafeInteger(pid) && pid > 0)
  assert.deepEqual(transferStates, [true])
  assert.equal(workerActive(), true)
 } finally {
  controller.abort()
  error = await stopped
 }
 assert.ok(tree, 'must wait for the real tree termination result')
 assert.equal(path.basename(tree.file), 'taskkill.exe')
 assert.deepEqual(tree.args, ['/PID', String(wrapperProcess.pid), '/T', '/F'])
 assert.notEqual(wrapperProcess.exitCode, null)

 // Check liveness before yielding to the write that opens the late-write gate.
 const survived = workerActive()
 await fs.writeFile(release, '')
 if (survived) await waitForFile(output)
 if (tree.failure) {
  // cmd can exit with its foreground child before taskkill reaches the root.
  // Require that specific race, without depending on the language of Windows.
  assert.equal(tree.failure.code, 255)
  assert.equal(wrapperProcess.exitCode, 1)
  assert.ok(onlyWrapperFailed(tree, pid, wrapperProcess.pid, process.pid))
  assert.equal(error?.code, 'OUTCOME_UNKNOWN')
  assert.deepEqual(transferStates, [true])
 } else {
  assert.equal(error?.code, 'CANCELLED')
  assert.deepEqual(transferStates, [true, false])
 }
 assert.equal(error.outcome, 'unknown')
 assert.equal(error.retryable, false)
 await assert.rejects(fs.access(output), { code: 'ENOENT' })
 assert.equal(survived, false)
 assert.equal(sibling.exitCode, null)
 assert.equal(sibling.signalCode, null)
})

for (const [expected, failure] of [
 ['TIMEOUT', null],
 ['CANCELLED', null],
 ['OUTCOME_UNKNOWN', new Error('taskkill failed')],
 ['OUTCOME_UNKNOWN', Object.assign(new Error('taskkill failed'), { code: 255 })],
]) {
 test(`Windows wrapper tree stop waits for confirmation and reports ${expected}${failure?.code ? ' after exit 255' : ''}`, {
  skip: process.platform !== 'win32', timeout: 5000,
 }, async () => {
  const child = Object.assign(new EventEmitter(), {
   pid: 12345, exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
   kill() { assert.fail('wrapper must stay rooted until tree termination') },
   unref() {},
  })
  const taskkill = Promise.withResolvers()
  const { runHostCommand } = load('src/main/lib/hdc/hostCommand.ts', {
   'cross-spawn': () => child,
   'node:child_process': {
    spawn() { assert.fail('expected the Windows wrapper launcher') },
    execFile(file, args, options, complete) { taskkill.resolve({ file, args, options, complete }) },
   },
  })
  const controller = new AbortController()
  const transferStates = []
  let settled = false
  const pending = runHostCommand({ bin: 'fixture.cmd', host: '127.0.0.1', port: 18742 }, 'fixture', ['file', 'recv'],
   {
    ...context(), deadline: Date.now() + (expected === 'TIMEOUT' ? 30 : 3000), signal: controller.signal,
    reportSnapshotTransfer: active => transferStates.push(active),
   })
  void pending.then(() => { settled = true }, () => { settled = true })
  if (expected !== 'TIMEOUT') controller.abort()
  const { file, args, options, complete } = await taskkill.promise
  assert.equal(path.basename(file), 'taskkill.exe')
  assert.deepEqual(args, ['/PID', String(child.pid), '/T', '/F'])
  assert.equal(options.shell, false)
  assert.equal(options.timeout, 5000)
  // A confirmed stop needs both signals, in either order.
  const treeFirst = expected === 'CANCELLED'
  if (treeFirst) complete(null)
  else child.emit('close', 1)
  await delay(0)
  assert.equal(settled, false)
  assert.deepEqual(transferStates, [true])
  if (treeFirst) child.emit('close', 1)
  else complete(failure)
  await assert.rejects(pending, { code: expected, outcome: 'unknown', retryable: false })
  assert.deepEqual(transferStates, failure ? [true] : [true, false])
 })
}

test('deadline terminates only the owned host process and reports unconfirmed device outcome',async t=>{
 const file=await fixture(t,'setInterval(()=>{},1000)');const {runHostCommand}=host()
 await assert.rejects(runHostCommand({bin:file,host:'127.0.0.1',port:8710},'h',['install','x.hap'],{...context(),deadline:Date.now()+30}),{code:'TIMEOUT',outcome:'unknown'})
})

function nativeTransfer(t, kill) {
 t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
 const child = Object.assign(new EventEmitter(), {
  pid: 12345, exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
  kill: t.mock.fn(kill), unref: t.mock.fn(),
 })
 const protocol = load('src/common/automation/protocol.ts')
 const { runHostCommand } = load('src/main/lib/hdc/hostCommand.ts', {
  '../../../common/automation/protocol': protocol,
  'node:child_process': { spawn: () => child },
 })
 const controller = new AbortController()
 const pending = runHostCommand({ bin: 'fixture', host: '127.0.0.1', port: 8710 }, 'h', ['file', 'recv'], {
  ...context(), deadline: Date.now() + 10_000, signal: controller.signal,
 })
 let failure
 void pending.catch(error => { failure = error })
 return {
  child, pending, controller, protocol,
  get failure() { return failure },
  signals: () => child.kill.mock.calls.map(call => call.arguments[0]),
 }
}

test('native HDC cancellation waits for close after escalation', async t => {
 const transfer = nativeTransfer(t, () => true)
 transfer.controller.abort()
 assert.deepEqual(transfer.signals(), ['SIGTERM'])
 t.mock.timers.tick(5000)
 await new Promise(setImmediate)
 assert.deepEqual(transfer.signals(), ['SIGTERM', 'SIGKILL'])
 assert.equal(transfer.failure, undefined)
 transfer.child.emit('close', null)
 await assert.rejects(transfer.pending, { code: 'CANCELLED', outcome: 'unknown' })
 assert.equal(transfer.child.unref.mock.callCount(), 0)
})

test('native HDC timeout without close reports unconfirmed cleanup and releases handles', async t => {
 const transfer = nativeTransfer(t, () => true)
 t.mock.timers.tick(10_000)
 t.mock.timers.tick(5000)
 t.mock.timers.tick(4999)
 await new Promise(setImmediate)
 assert.equal(transfer.failure, undefined)
 t.mock.timers.tick(1)
 await assert.rejects(transfer.pending, transfer.protocol.UnconfirmedProcessCleanup)
 assert.deepEqual(transfer.signals(), ['SIGTERM', 'SIGKILL'])
 assert.equal(transfer.child.stdout.destroyed, true)
 assert.equal(transfer.child.stderr.destroyed, true)
 assert.equal(transfer.child.unref.mock.callCount(), 1)
 transfer.child.emit('close', null)
 assert.equal(transfer.child.unref.mock.callCount(), 1)
})

test('native HDC signal errors do not substitute for process closure', async t => {
 const transfer = nativeTransfer(t, function (signal) {
  const failure = Object.assign(new Error('Could not send signal'), { code: 'EPERM' })
  if (signal === 'SIGTERM') throw failure
  this.emit('error', failure)
  return false
 })
 transfer.controller.abort()
 t.mock.timers.tick(5000)
 await new Promise(setImmediate)
 assert.deepEqual(transfer.signals(), ['SIGTERM', 'SIGKILL'])
 assert.equal(transfer.failure, undefined)
 transfer.child.emit('close', null)
 await assert.rejects(transfer.pending, { code: 'CANCELLED', outcome: 'unknown' })
})

test('nonzero status and oversized stdout are failures rather than partial successes',async t=>{
 const {runHostCommand}=host()
 const fail=await fixture(t,'process.stdout.write("partial");process.exitCode=2');await assert.rejects(runHostCommand({bin:fail,host:'127.0.0.1',port:8710},'h',['install','x'],context()),{code:'OUTCOME_UNKNOWN'})
 const big=await fixture(t,'process.stdout.write("x".repeat(1024*1024+1))');await assert.rejects(runHostCommand({bin:big,host:'127.0.0.1',port:8710},'h',['install','x'],context()),{code:'OUTCOME_UNKNOWN'})
})
test('finite log capture stops its own reader and marks bounded output truncation',async t=>{
 const {captureHostOutput}=host();const file=await fixture(t,'process.stdout.write("x".repeat(100));setInterval(()=>{},1000)')
 const result=await captureHostOutput({bin:file,host:'127.0.0.1',port:8710},'h',['shell','hilog'],context(),500,16)
 assert.equal(result.bytes.length,16);assert.equal(result.truncated,true)
})
test('finite log duration ends a quiet reader without reporting a command failure',async t=>{
 const {captureHostOutput}=host();const file=await fixture(t,'setInterval(()=>{},1000)')
 const result=await captureHostOutput({bin:file,host:'127.0.0.1',port:8710},'h',['shell','hilog'],context(),50,1024)
 assert.equal(result.bytes.length,0);assert.equal(result.truncated,false)
})
