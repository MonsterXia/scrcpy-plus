const bindRoute = () => ({ signal: new AbortController().signal, assertCurrent() {} })
const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-automation.cjs')
const ctx=()=>({clientId:'test',deadline:Date.now()+1000,signal:new AbortController().signal})
test('Harmony tool adapter fixes the target key and rejects unsupported/unready targets before business calls',async()=>{
 const {createDeviceToolHandlers}=load('src/main/automation/adapters/harmonyTools.ts');const calls=[]
 const handlers=createDeviceToolHandlers({bindRoute,discover:async()=>({targets:[{key:'h',platform:'harmony',state:'ready'},{key:'a',platform:'android',state:'ready'},{key:'u',platform:'harmony',state:'unavailable'}],errors:[]}),shell:async(key,command,context)=>{calls.push({key,command,signal:context.signal});return 'result'},overview:async(key,context)=>({value:await context.shell('read')}),appsList:async()=>[],appsInfo:async()=>[],appsTop:async()=>({}),processes:async()=>[]})
 for(const [device,code] of [['a','UNSUPPORTED'],['u','UNAVAILABLE'],['none','NOT_FOUND']])await assert.rejects(handlers['overview.get']({device},ctx()),{code})
 const result=await handlers['overview.get']({device:'h'},ctx());assert.deepEqual(result,{value:'result'});assert.equal(calls[0].key,'h');assert.equal(calls.length,1)
})
test('tool deadline/cancellation is checked between shared business reads without retrying',async()=>{
 const {createDeviceToolHandlers}=load('src/main/automation/adapters/harmonyTools.ts');let calls=0;const abort=new AbortController()
 const handlers=createDeviceToolHandlers({bindRoute,discover:async()=>({targets:[{key:'h',platform:'harmony',state:'ready'}],errors:[]}),shell:async()=>{calls++;abort.abort();return 'read'},overview:async(_key,c)=>{await c.shell('first');return c.shell('second')},appsList:async()=>[],appsInfo:async()=>[],appsTop:async()=>({}),processes:async()=>[]})
 await assert.rejects(handlers['overview.get']({device:'h'},{...ctx(),signal:abort.signal}),{code:'CANCELLED'});assert.equal(calls,1)
})
test('app identifiers cannot enter shell syntax and absent devices during provider errors are unavailable',async()=>{
 const {createDeviceToolHandlers}=load('src/main/automation/adapters/harmonyTools.ts');let calls=0
 const deps={bindRoute,discover:async()=>({targets:[{key:'h',platform:'harmony',state:'ready'}],errors:[]}),shell:async()=>'',overview:async()=>({}),appsList:async()=>[],appsInfo:async()=>{calls++;return []},appsTop:async()=>({}),processes:async()=>[]}
 const handlers=createDeviceToolHandlers(deps)
 await assert.rejects(handlers['apps.info']({device:'h',bundle:'app; rm x'},ctx()),{code:'INVALID_ARGUMENT'});assert.equal(calls,0)
 const failed=createDeviceToolHandlers({...deps,discover:async()=>({targets:[],errors:['harmony']})});await assert.rejects(failed['overview.get']({device:'missing'},ctx()),{code:'UNAVAILABLE'})
})
test('shared base query uses the explicit bounded transport and rejects a different target context',async()=>{
 const base=load('src/main/lib/hdc/base.ts',{'share/main/lib/util':{handleEvent(){}},'share/common/log':()=>({debug(){}})})
 const commands=[],context={...ctx(),deviceKey:'h',shell:async command=>{commands.push(command);return 'PID %CPU TIME+ RES USER NAME ARGS\n1 0 0 1 root app app --flag'}}
 const rows=await base.getProcesses('h',context);assert.equal(rows[0].pid,'1');assert.equal(rows[0].args,'app --flag');assert.equal(commands.length,1)
 await assert.rejects(base.shell('other','read',context),/mismatch/)
})
test('application writes do not retry and distinguish validation from unconfirmed dispatch',async()=>{
 const {createDeviceToolHandlers}=load('src/main/automation/adapters/harmonyTools.ts');let writes=0
 const deps={bindRoute,discover:async()=>({targets:[{key:'h',platform:'harmony',state:'ready'}],errors:[]}),shell:async()=>'',host:async()=>{writes++;throw Error('lost acknowledgement')},overview:async()=>({}),appsList:async()=>[],appsInfo:async()=>[],appsTop:async()=>({}),processes:async()=>[],writeApp:async(_action,_key,_p,c)=>c.host(['write'])}
 const handlers=createDeviceToolHandlers(deps)
 await assert.rejects(handlers['apps.start']({device:'h',bundle:'good',ability:'Bad;cmd'},ctx()),{code:'INVALID_ARGUMENT',outcome:'not-started'})
 await assert.rejects(handlers['apps.uninstall']({device:'h',bundle:'good'},ctx()),{code:'OUTCOME_UNKNOWN',outcome:'unknown'});assert.equal(writes,1)
})
test('port node validation rejects wildcard/whitespace and accepts only explicit addresses',()=>{
 const {validatePortNode}=load('src/main/automation/adapters/harmonyTools.ts')
 for(const value of ['tcp:0','tcp:65536','*','tcp:1 tcp:2','localabstract:a;cmd','jdwp:3'])assert.throws(()=>validatePortNode(value,false),{code:'INVALID_ARGUMENT'})
 for(const value of ['tcp:1234','localabstract:debug.socket','localfilesystem:/tmp/test.sock'])validatePortNode(value,false)
 validatePortNode('jdwp:123',true)
})
test('confirmed install reports staging cleanup independently instead of device outcome unknown',async()=>{
 const {createDeviceToolHandlers}=load('src/main/automation/adapters/harmonyTools.ts')
 const h=createDeviceToolHandlers({bindRoute,discover:async()=>({targets:[{key:'h',platform:'harmony',state:'ready'}],errors:[]}),writeApp:async()=>({value:undefined,cleanupConfirmed:false})})
 assert.deepEqual(await h['apps.install']({device:'h',path:'/tmp/test.hap'},ctx()),{completed:true,cleanupConfirmed:false})
})

test('HAP staging pins the discovered generation, endpoint and daemon until dispatch', async t => {
  const fs = require('node:fs/promises')
  const { join } = require('node:path')
  const root = await fs.mkdtemp(join(require('node:os').tmpdir(), 'scrcpy-hap-route-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const path = join(root, 'file.hap')
  await fs.writeFile(path, Buffer.from([80, 75, 3, 4]))
  const sideEffects = {
    'share/main/lib/util': { handleEvent() {}, resolveResources: () => 'hdc' },
    'share/main/lib/window': { sendAll() {} },
    'share/common/log': () => ({ info() {}, warn() {} }),
  }
  const base = load('src/main/lib/hdc/base.ts', sideEffects)
  const bundle = load('src/main/lib/hdc/bundle.ts', {
    ...sideEffects, './base': base, './onlineBundleInfo': {},
  })
  const key = 'device'
  const opening = Promise.withResolvers()
  const { EventEmitter } = require('node:events')
  let tracker
  let attempts = 0
  const client = {
    options: { host: '127.0.0.1', port: 8710, bin: 'hdc' },
    async trackTargets() {
      if (++attempts === 1) return opening.promise
      tracker = Object.assign(new EventEmitter(), { end() {} })
      return tracker
    },
    listTargets: async () => [key],
  }
  const noop = { init() {} }
  const hdc = load('src/main/lib/hdc.ts', {
    ...sideEffects, 'node:process': { env: {} }, electron: { app: { on() {} } },
    '@scrcpy-plus/hdc-client': { createClient: () => client }, './store': { getSettingsStore: () => ({ get() {} }) },
    './hdc/base': base, './hdc/bundle': bundle, './hdc/serverPort': { detectServerPort: async () => 8710 },
    './hdc/finiteShell': { runFiniteShell: async () => '' }, './hdc/hostCommand': {},
    './hdc/shell': noop, './hdc/port': noop, './hdc/webview': noop, './hdc/uitest': noop,
    './hdc/hilog': { ...noop, invalidateHilog() {} },
  })
  await hdc.init()
  const devices = load('src/main/lib/devices/index.ts', {
    ...sideEffects, '../hdc': hdc, '../ios-provisioning': {}, electron: {},
    './android': { discoverAndroid: async () => ({ targets: [] }) }, './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [] },
  })
  let mode, writes, staged
  const { createAutomationRuntime } = load('src/main/automation/runtime.ts', {
    electron: { ipcMain: { handle() {} } },
    '../window/mergedMirrors': {}, '../window/main': {},
    '../window/nativeMirror': { nativeMirrors: { setAutomationHooks() {} } },
    '../window/screencast': { setAutomationHooks() {} },
    '../lib/devices': devices,
    './adapters/iosTools': { createIosTools: () => ({ tools: {} }) },
    './adapters/webTools': { harmonyWebTools: {} },
    './adapters/usbPorts': { createUsbPorts: () => ({ tools: {} }) },
    './adapters/androidTools': { androidTools: {} },
    '../lib/hdc': hdc, '../lib/hdc/port': {}, '../lib/hdc/hilog': {}, '../lib/hdc/uitest': {},
    '../lib/hdc/base': base, '../lib/hdc/bundle': bundle, '../lib/hdc/screencastInput': {},
    '../lib/hdc/captureSessions': { setCaptureInputGate() {} },
    'node:fs/promises': { ...fs, async stat(file, options) {
      const value = await fs.stat(file, options)
      staged = file
      if (mode === 'target') base.invalidateHdcTarget(key)
      if (mode === 'port') client.options = { ...client.options, port: 8711 }
      if (mode === 'daemon') tracker.emit('error', Error('same-port daemon replaced'))
      return value
    } },
    '../lib/hdc/hostCommand': { async runHostCommand(endpoint, device, args, context) {
      writes.push([endpoint.port, device, ...args])
      if (mode === 'in-flight') {
        base.invalidateHdcTarget(key)
        assert.equal(context.signal.aborted, true)
      }
      return 'install bundle successfully'
    } },
  })
  const service = createAutomationRuntime('fixture', 'test')
  for (mode of ['opening', 'target', 'port', 'daemon', 'in-flight', 'normal']) {
    writes = []
    staged = undefined
    client.options = { ...client.options, port: 8710 }
    const request = service.dispatch({ apiVersion: 1, requestId: 'test', clientId: 'test',
      operation: 'apps.install', params: { device: key, path } }, ctx())
    if (mode === 'opening') {
      // The independent list/parameter sockets can already see the original
      // device while the tracker's handshake is still pending.
      await new Promise(resolve => setImmediate(resolve))
      const initial = base.bindHdcRoute(key)
      opening.reject(Error('same-port daemon replaced during tracker handshake'))
      const result = await request
      assert.deepEqual(writes, [])
      assert.ok(initial.signal.aborted)
      assert.equal(result.error?.outcome, 'not-started')
      assert.equal(staged, undefined)
      continue
    }
    const result = await request
    assert.ok(staged, JSON.stringify(result))
    await assert.rejects(fs.stat(staged), { code: 'ENOENT' })
    if (mode === 'normal') assert.deepEqual(result.data, { completed: true, cleanupConfirmed: true })
    else assert.equal(result.error.outcome, mode === 'in-flight' ? 'unknown' : 'not-started')
    assert.deepEqual(writes, mode === 'normal' || mode === 'in-flight' ? [[8710, key, 'install', '-r', staged]] : [])
  }
})
