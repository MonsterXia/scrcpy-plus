const {test}=require('node:test'),assert=require('node:assert/strict')
const load=require('./helpers/load-ios.cjs')
test('iPhone diagnosis reads only developer mode and GET status without credential restore or session writes', async () => {
  const calls = []
  const api = load('src/main/lib/ios-provisioning/index.ts', {
    electron: { app: { getPath: () => '/fixture', getAppPath: () => '/fixture' } },
    './helper': { IosHelper: class {
      async run(kind, payload, event, signal, readOnly) {
        calls.push([kind, payload.op, readOnly])
        return { developerMode: false }
      }
    } },
    '../devices/ios-wda': { WdaClient: class {
      async request(method, path) {
        calls.push([method, path])
        return { value: { ready: true, scrcpyPlusProtocolVersion: 1, scrcpyPlusRunnerId: 'fixture-runner' } }
      }
    } },
  })
  const result = await api.inspectIosServices('01234567')
  assert.equal(result.mode, 'developerOff')
  assert.equal(result.wda, 'confirmed')
  assert.deepEqual(calls, [['device', 'inspect', true], ['GET', '/status']])
})
function fixture(run, data) {
 return load('src/main/lib/ios-provisioning/index.ts',{
  electron:{app:{getPath:()=>'/synthetic',getAppPath:()=>'/synthetic',isPackaged:false}},
  'node:fs/promises':{readFile:async()=>{if(data)return JSON.stringify(data);throw Error('ENOENT')}},
  '../devices/ios-wda':{WdaClient:class {}},
  './helper':{IosHelper:class {async run(_kind,request,_event,signal){return run(request,signal)}}},
 })
}
test('external WDA mode never prepares bound iPhones during a long mixed-device verification', async t => {
  const previous = process.env.SCRCPY_PLUS_WDA_MODE
  process.env.SCRCPY_PLUS_WDA_MODE = 'external'
  t.after(() => {
    if (previous === undefined) delete process.env.SCRCPY_PLUS_WDA_MODE
    else process.env.SCRCPY_PLUS_WDA_MODE = previous
  })
  const binding = { teamId: 'TEAM123456', bundleId: 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456' }
  const calls = []
  const api = fixture(async request => { calls.push(request.op); return { authenticated: false } },
    { devices: { '01234567': binding, '87654321': binding } })
  const bundle = require('./helpers/load-automation.cjs')
  const devices = bundle('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../ios-provisioning': api,
    '../hdc': { deviceEvents: { on() {} }, getHarmonyTargetSnapshot: async () => ({ targets: [{ key: 'fixture' }] }) },
    './android': { discoverAndroid: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => ['01234567', '87654321'].map(connectionId => ({
      key: 'ios:' + connectionId, connectionId, platform: 'ios', transport: 'usb', state: 'ready',
    })) },
    '../../window/screencast': { listSessions: () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
  })
  t.mock.timers.enable({ apis: ['setInterval'] })
  devices.init()
  assert.equal((await devices.getDevices()).targets.length, 3)
  t.mock.timers.tick(121000)
  await new Promise(setImmediate)
  assert.deepEqual(calls, [])
  await api.prepareManagedIos('01234567')
  await assert.rejects(api.recoverManagedIos('01234567', new AbortController().signal))
  assert.deepEqual(calls, [])
  const { createAutomationService } = bundle('src/main/automation/service.ts')
  const service = createAutomationService({ instanceId: 'fixture', version: 'test', discover: devices.getDevices })
  const { data } = await service.dispatch({ apiVersion: 1, requestId: 'r', clientId: 'c', operation: 'doctor', params: {} },
    { clientId: 'c', deadline: Date.now() + 2000, signal: new AbortController().signal })
  assert.equal(data.wdaMode, 'external')
})

test('rejected credentials stay visible on the login form across status polls',async()=>{
 const api=fixture(async request=>{if(request.op==='account')return {authenticated:false};throw Error('invalid-credentials')})
 const result=await api.iosSetup('01234567',{action:'login',email:'test@example.com',password:'synthetic'})
 assert.equal(result.phase,'login');assert.equal(result.error,'invalid-credentials')
 assert.deepEqual(await api.iosSetup('01234567',{action:'status'}),result)
})
test('preparation errors stay redacted across subsequent status polls',async()=>{
 const teamId='TEAM123456'
 const binding={teamId,bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.'+teamId}
 const api=fixture(async request=>{
  if(request.op==='account')return {authenticated:true,teams:[{id:teamId}]}
  throw Error('internal file or device diagnostic')
 },{team:binding,devices:{'01234567':binding}})
 const result=await api.iosSetup('01234567',{action:'prepare'})
 assert.equal(result.error,'device-error')
 const polled=await api.iosSetup('01234567',{action:'status'})
 assert.equal(polled.phase,'error');assert.equal(polled.error,result.error)
})
test('window cancellation while restoring account prevents later login',async()=>{
 let restore;const calls=[]
 const api=fixture(async request=>{calls.push(request.op);if(request.op==='account')return new Promise(r=>restore=r);return {authenticated:true,teams:[]}})
 const controller=new AbortController()
 const pending=api.iosSetup('01234567',{action:'login',email:'test@example.com',password:'synthetic'},controller.signal)
 await new Promise(setImmediate);controller.abort(Error('cancelled'));restore({authenticated:false})
 await assert.rejects(pending,/cancelled/);assert.deepEqual(calls,['account'])
})
test('cancelled automatic connection cannot renew after shared account restore finishes',async()=>{
 let restore;const calls=[]
 const binding={teamId:'TEAM123456',bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'}
 const api=fixture(async request=>{calls.push(request.op);if(request.op==='account')return new Promise(r=>restore=r);throw Error('unexpected device work')},{devices:{'01234567':binding}})
 const controller=new AbortController()
 const pending=api.prepareManagedIos('01234567',controller.signal)
 await new Promise(setImmediate);controller.abort(Error('cancelled'));restore({authenticated:true,teams:[{id:'TEAM123456'}]})
 await assert.rejects(pending,/cancelled/);assert.deepEqual(calls,['account'])
})
test('window cancellation reaches an already running helper login',async()=>{
 let helperSignal,finish
 const api=fixture(async(request,signal)=>{
  if(request.op==='account')return {authenticated:false}
  helperSignal=signal;return new Promise(r=>finish=r)
 })
 const controller=new AbortController()
 const pending=api.iosSetup('01234567',{action:'login',email:'test@example.com',password:'synthetic'},controller.signal)
 await new Promise(setImmediate);controller.abort(Error('cancelled'));finish({authenticated:true,teams:[]})
 const state=await pending
 assert.equal(helperSignal.aborted,true);assert.equal(state.phase,'cancelled');assert.equal(state.authenticated,false)
})

test('repair after late authorization inspects only the device binding when the default signing team has changed',async()=>{
 const binding=teamId=>({teamId,bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.'+teamId})
 const phone=binding('TEAM123456'), other=binding('TEAM567890'), calls=[]
 const api=fixture(async request=>{
   if(request.op==='account')return {authenticated:true,teams:[]}
   calls.push(request)
   throw Error('device-locked')
 },{team:other,devices:{'01234567':phone}})
 const result=await api.iosSetup('01234567',{action:'prepare'},new AbortController().signal,{useDeviceBinding:true})
 assert.equal(result.error,'device-locked')
 assert.equal(calls.length,1)
 assert.equal(calls[0].bundleId,phone.bundleId)
})

test('startup and automatic renewal respect an interrupted installation persisted on disk', async () => {
  const udid = '01234567', teamId = 'TEAM123456'
  const binding = { teamId, bundleId: 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.' + teamId, installPending: true }
  const calls = []
  const api = fixture(async request => {
    calls.push(request.op)
    if (request.op === 'account') return { authenticated: true, teams: [{ id: teamId }] }
    throw Error('unexpected device request')
  }, { devices: { [udid]: binding } })
  await api.renewIos([udid])
  await assert.rejects(api.prepareManagedIos(udid), /binding-unconfirmed/)
  assert.equal((await api.iosSetup(udid, { action: 'status' })).error, 'binding-unconfirmed')
  assert.deepEqual(calls, ['account'])
})
