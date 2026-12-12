const {test}=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream')
const load=require('./helpers/load-ios.cjs')
const path=require('node:path')

test('install-ready prompts a fresh inspection before the signer gets permission to install', async () => {
 const udid = '01234567', teamId = 'TEAM123456', scope = 'a'.repeat(64)
 const root = path.resolve('synthetic'), bundleId = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.' + teamId
 for (const status of [{availability:'absent'}, {availability:'unknown'}, {busy:true}]) {
   const messages = []
   const journal = path.resolve('synthetic-profile', 'ios-reservations')
   const staging = path.join(journal, 'wda-staging', require('node:crypto').createHash('sha256').update(udid).digest('hex'))
   const spawn = (executable, _args, { env }) => {
     const signer = path.parse(executable).name === 'ios-sign'
     assert.equal(env.SCRCPY_PLUS_WDA_STAGING, signer ? staging : undefined)
     const child = Object.assign(new EventEmitter(), {stdin:new PassThrough(), stdout:new PassThrough(), stderr:new PassThrough(), exitCode:null, killed:false})
     const reply = value => child.stdout.write(JSON.stringify(value) + '\n')
     const close = code => { child.exitCode = code; child.emit('close', code) }
     child.kill = () => { child.killed = true; setImmediate(() => close(1)) }
     child.stdin.on('data', data => {
       const request = JSON.parse(data)
       messages.push(request)
       setImmediate(() => {
         if (!signer) { reply({result:{ready:false, ...status}}); close(0) }
         else if (request.op === 'install') reply({event:'install-ready'})
         else { reply({result:{bundleId}}); close(0) }
       })
     })
     return child
   }
   const {IosHelper} = load('src/main/lib/ios-provisioning/helper.ts', {
     'node:child_process':{spawn}, '../devices/ios-wda':{},
     'node:fs/promises':{mkdtemp:async()=>root, chmod:async()=>{}, rm:async()=>{},
       mkdir:async directory=>assert.equal(directory, staging)},
   })
   const helper = new IosHelper(root, scope, true, journal)
   helper.verified = Promise.resolve()
   const install = helper.run('sign', {op:'install', udid, teamId}, event => messages.push({...event}), new AbortController().signal)
   const expected = [{op:'install', udid, teamId, scope, ipa:path.join(root,'WDA.ipa')}, {op:'inspect', udid, bundleId, scope}]
   if (status.availability === 'absent') {
     assert.equal((await install).bundleId, bundleId)
     expected.push({event:'install-authorized'}, {action:'install'})
   } else {
     await assert.rejects(install, {message:status.busy ? 'busy' : 'status-unknown'})
   }
   assert.deepEqual(messages, expected)
 }
})

test('a stalled verification times out independently of time spent entering the code',async context=>{
 context.mock.timers.enable({apis:['setTimeout']})
 const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough(),stdin:new PassThrough(),kill(){setImmediate(()=>this.emit('close',null))}})
 const {IosHelper}=load('src/main/lib/ios-provisioning/helper.ts',{
  'node:child_process':{spawn:()=>child},'node:fs/promises':{mkdtemp:async()=>'/synthetic',chmod:async()=>{},rm:async()=>{}},
  '../devices/ios-wda':{},
 })
 const helper=new IosHelper('/synthetic','scope');helper.verified=Promise.resolve()
 let challenged
 const ready=new Promise(resolve=>challenged=resolve)
 const login=helper.run('sign',{op:'login'},challenged,new AbortController().signal)
 await new Promise(setImmediate)
 child.stdout.write('{"event":"challenge","challenge":{"numbers":[]}}\n');await ready
 context.mock.timers.tick(90000)
 helper.reply({action:'code',code:'123456'})
 const timedOut=assert.rejects(login,/timeout/)
 context.mock.timers.tick(60000);await timedOut
})
test('recovering an obsolete reservation preserves a foreign session busy state',async()=>{
 let held={runnerId:'old-runner-123',sessionId:'old-session'},inspections=0
 const inspected={ready:true,busy:true,installed:true,expiresAt:9e12,developerMode:true,availability:'available'}
 const spawn=()=>{
  const child=new EventEmitter()
  Object.assign(child,{stdout:new PassThrough(),stderr:new PassThrough(),stdin:new PassThrough(),exitCode:null,killed:false,kill(){this.killed=true}})
  const result={...inspected,expiresAt:++inspections===1?9e12:8e12}
  setImmediate(()=>{child.stdout.write(JSON.stringify({result})+'\n');child.exitCode=0;child.emit('close',0)})
  return child
 }
 const {IosHelper}=load('src/main/lib/ios-provisioning/helper.ts',{
  'node:child_process':{spawn},'node:fs/promises':{mkdtemp:async()=>'/synthetic',chmod:async()=>{},rm:async()=>{}},
  '../devices/ios-wda':{WdaClient:class{async request(method){assert.equal(method,'GET');return {sessionId:'foreign-session',value:{ready:true,scrcpyPlusProtocolVersion:1,scrcpyPlusRunnerId:'new-runner-123'}}}}},
 })
 const helper=new IosHelper('/synthetic','a'.repeat(64));helper.verified=Promise.resolve()
 helper.journal=()=>({load:async()=>held,clear:async()=>{held=undefined}})
 const result=await helper.run('device',{op:'inspect',udid:'01234567',bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'},()=>{},new AbortController().signal)
 assert.equal(held,undefined);assert.equal(result.busy,true);assert.equal(result.expiresAt,8e12)
})
