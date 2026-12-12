const {test}=require('node:test')
const assert=require('node:assert/strict')
const load=require('./helpers/load-ios.cjs')
const {IosProvisioning}=load('src/main/lib/ios-provisioning/manager.ts')
function fixture(options={}) {
 let now=1000000000, saved, busy=false
 const calls=[], events=[]
 const binding={teamId:'TEAM123456',bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'}
 const data={team:binding,devices:{'01234567':binding}}
 const adapter={
  run:async(kind,payload,emit,signal)=>{
   calls.push([kind,payload.op]); if(options.run) return options.run(kind,payload,emit,signal)
   if(payload.op==='inspect')return {installed:true,expiresAt:now+7*86400000,ready:true,busy:false,developerMode:true,...options.inspect}
   if(payload.op==='account')return {authenticated:true,teams:[{id:'TEAM123456',name:'Personal Team'}]}
   return {ready:true}
  },
  readOccupant: async () => ({runnerId:'runner-123',sessionId:'session-123'}),
  releaseOccupant: options.release || (async () => {throw Error('Unexpected release')}),
  save:async d=>{saved=d},isBusy:()=>busy,now:()=>now
 }
 const manager=new IosProvisioning(adapter,data,s=>events.push(s))
 return {manager,calls,events,binding,data,setBusy:v=>busy=v,advance:n=>now+=n,saved:()=>saved}
}
test('healthy installation is inspected but never resigned',async()=>{
 const f=fixture();await f.manager.prepare('01234567');assert.deepEqual(f.calls,[['device','inspect']])
})
test('due profile renews before startup and persists only binding',async()=>{
 let inspections=0
 const f=fixture({run:async(kind,p)=>p.op==='inspect'?{installed:true,expiresAt:++inspections===1?1:9e12,ready:false,busy:false,developerMode:true}: {ready:true}})
 await f.manager.prepare('01234567');assert.deepEqual(f.calls.map(x=>x[1]),['inspect','install','inspect','start']);assert.equal(f.saved().devices['01234567'].teamId,'TEAM123456')
})
test('background renewal uses the bound team at the inclusive 24-hour deadline', async () => {
 const day = 86400000, udid = '01234567'
 for (const remaining of [day + 1, day]) {
   const f = fixture({run: async (kind, request) => {
     if (kind === 'device' && request.op === 'inspect') {
       assert.equal(request.udid, udid)
       assert.equal(request.bundleId, f.binding.bundleId)
       return { installed:true, expiresAt:1000000000 + remaining, ready:true, busy:false, developerMode:true }
     }
     assert.deepEqual({ ...request }, { op:'install', udid, teamId:f.binding.teamId })
     assert.equal(kind, 'sign')
     throw Error('auth-required')
   }})
   f.data.team = { teamId:'TEAM654321', bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM654321' }
   await f.manager.renew([udid])
   if (remaining > day) {
     assert.deepEqual(f.calls, [['device','inspect']])
     assert.equal(f.manager.status(udid).phase, 'ready')
   } else {
     assert.deepEqual(f.calls, [['device','inspect'],['sign','install']])
     assert.equal(f.manager.status(udid).phase, 'login')
     assert.equal(f.manager.status(udid).error, 'auth-required')
     assert.equal(JSON.stringify(f.saved()), JSON.stringify(f.data))
     assert.equal(f.saved().devices[udid].installPending, undefined)
   }
 }
})
test('active desktop or foreign WDA session is never reinstalled',async()=>{
 const f=fixture({inspect:{expiresAt:1,busy:true}});await f.manager.prepare('01234567');assert.equal(f.calls.length,1)
 f.setBusy(true);await f.manager.prepare('01234567');assert.equal(f.calls.length,1)
})
test('simultaneous preparation is deduplicated',async()=>{
 const f=fixture();await Promise.all([f.manager.prepare('01234567'),f.manager.prepare('01234567')]);assert.equal(f.calls.length,1)
})
test('post-install missing profile fails before launch',async()=>{
 const f=fixture({inspect:{installed:false,expiresAt:null,ready:false}})
 await assert.rejects(f.manager.prepare('01234567'));assert.equal(f.calls.some(x=>x[1]==='start'),false)
})
test('renewal visits only known connected idle devices and backs off failures',async()=>{
 const f=fixture({run:async()=>{throw new Error('device-error')}})
 await f.manager.renew(['different']);assert.equal(f.calls.length,0)
 await f.manager.renew(['01234567']);await f.manager.renew(['01234567']);assert.equal(f.calls.length,1)
 f.advance(16*60000);await f.manager.renew(['01234567']);assert.equal(f.calls.length,2)
})
test('cancel aborts preparation and blocks late installation',async()=>{
 let resume
 const f=fixture({run:()=>new Promise(r=>resume=r)})
 const pending=f.manager.prepare('01234567');await Promise.resolve();f.manager.cancel('01234567');resume({installed:false,ready:false})
 await assert.rejects(pending);assert.equal(f.calls.length,1)
})
test('unmanaged device cannot silently borrow account or install',async()=>{
 const f=fixture();await assert.rejects(f.manager.prepare('01234568',false));assert.equal(f.calls.length,0)
})
test('cancelling team selection during save cannot start installation',async()=>{
 let resolveSave;const calls=[]
 const m=new IosProvisioning({now:()=>0,isBusy:()=>false,save:()=>new Promise(r=>resolveSave=r),run:async(k,p)=>{calls.push(p.op);return {authenticated:true,teams:[{id:'TEAM123456'}]}}},{devices:{}},()=>{})
 await m.restore();const selected=m.selectTeam('01234567','TEAM123456');m.cancel('01234567');resolveSave();await assert.rejects(selected);assert.deepEqual(calls,['account'])
})
test('late restore cannot overwrite successful login',async()=>{
 let finishRestore
 const m=new IosProvisioning({now:()=>0,isBusy:()=>false,save:async()=>{},run:async(k,p)=>p.op==='account'?new Promise(r=>finishRestore=r):{authenticated:true,teams:[{id:'TEAM123456'}]}},{devices:{}},()=>{})
 const pending=m.restore();await m.login('01234567','test@example.com','not-a-real-password');finishRestore({authenticated:false});await pending;assert.equal(m.status('01234567').authenticated,true)
})

for (const operation of ['login', 'logout']) {
  test(`cancelled ${operation} reads the committed account independently of the window`, async () => {
    const started = Promise.withResolvers(), reconcile = Promise.withResolvers()
    let authenticated = operation === 'logout'
    const f = fixture({ run: async (_kind, request, _emit, signal) => {
      if (request.op === operation) {
        authenticated = !authenticated
        started.resolve()
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true }))
      }
      if (f.calls.length > 2) {
        assert.equal(signal.aborted, false)
        await reconcile.promise
      }
      return { authenticated, teams: authenticated ? [{ id: 'OTHER12345', name: 'Other Team' }] : [] }
    } })
    await f.manager.restore()
    const caller = new AbortController()
    const action = operation === 'login'
      ? f.manager.login('01234567', 'synthetic@example.com', 'synthetic', caller.signal)
      : f.manager.logout('01234567', caller.signal)
    const rejected = assert.rejects(action, /cancelled/)
    await started.promise
    caller.abort()
    await new Promise(setImmediate)
    assert.deepEqual(f.calls.map(([, op]) => op), ['account', operation, 'account'])
    await assert.rejects(f.manager.logout('01234568'), /busy/)
    reconcile.resolve()
    await rejected
    assert.equal(f.manager.status('01234567').authenticated, operation === 'login')
    assert.equal(f.data.team, undefined)
    assert.equal(f.manager.managed('01234567'), true)
  })
}
test('unknown WDA availability never allows renewal',async()=>{
 const f=fixture({inspect:{installed:true,expiresAt:1,ready:false,busy:false,availability:'unknown'}})
 await assert.rejects(f.manager.prepare('01234567'));assert.equal(f.calls.length,1)
})
test('reauthorization keeps signing credentials and device bindings',async()=>{
 const f=fixture();await f.manager.restore();f.manager.reauthorize('01234567');assert.equal(f.manager.status('01234567').phase,'login');assert.equal(f.manager.managed('01234567'),true);assert.deepEqual(f.calls,[['sign','account']])
})
test('submitted 2FA disables duplicate replies until a new challenge arrives',async()=>{
 let finish,emit
 const m=new IosProvisioning({now:()=>0,isBusy:()=>false,save:async()=>{},run:async(k,p,event)=>{emit=event;return new Promise(r=>finish=r)}},{devices:{}},()=>{})
 const pending=m.login('01234567','test@example.com','not-a-real-password');emit({event:'challenge',challenge:{sms:false,unknown:false,numbers:[]}})
 assert.equal(m.canReply('01234567'),true);assert.equal(m.canReply('01234568'),false)
 m.challengeSubmitted('01234567','code');assert.equal(m.canReply('01234567'),false)
 assert.equal(m.status('01234567').phase,'verifying')
 emit({event:'challenge',challenge:{sms:false,unknown:false,numbers:[],retry:true}})
 assert.equal(m.status('01234567').error,'invalid-code')
 m.challengeSubmitted('01234567','devices');assert.equal(m.status('01234567').phase,'sending')
 finish({authenticated:true,teams:[]});await pending
})
test('logout excludes account and device work until its helper and persistence finish',async()=>{
 let finishHelper,finishSave
 const calls=[]
 const binding={teamId:'TEAM123456',bundleId:'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456'}
 const m=new IosProvisioning({now:()=>0,isBusy:()=>false,
  save:()=>new Promise(r=>finishSave=r),
  run:async(k,p)=>{calls.push(p.op);if(p.op==='logout')return new Promise(r=>finishHelper=r);return {authenticated:true,teams:[{id:'TEAM123456'}]}}
 },{team:binding,devices:{'01234567':binding}},()=>{})
 await m.restore();const pending=m.logout('01234567')
 const excludes=async()=>{
  await assert.rejects(m.login('01234568','test@example.com','synthetic'),/busy/)
  await assert.rejects(m.prepare('01234567'),/busy/)
  await assert.rejects(m.logout('01234568'),/busy/)
  await assert.rejects(m.selectTeam('01234568','TEAM123456'),/team-unavailable/)
  await m.renew(['01234567']);assert.deepEqual(calls,['account','logout'])
 }
 await excludes();finishHelper({authenticated:false});await new Promise(setImmediate)
 await excludes();finishSave();await pending
 await m.login('01234568','test@example.com','synthetic');assert.equal(m.status('01234568').authenticated,true)
})
test('disposed manager rejects logout without touching saved credentials',async()=>{
 const f=fixture();f.manager.dispose();await assert.rejects(f.manager.logout('01234567'))
 assert.deepEqual(f.calls,[])
})
test('closing a waiter does not cancel the existing background renewal',async()=>{
 let finish,operationSignal
 const f=fixture({run:async(_kind,_payload,_event,signal)=>{operationSignal=signal;return new Promise(r=>finish=r)}})
 const renewal=f.manager.prepare('01234567',false)
 const controller=new AbortController()
 const waiter=f.manager.prepare('01234567',false,controller.signal)
 const rejected=assert.rejects(waiter,/cancelled/)
 controller.abort(Error('cancelled'))
 // The shared job finishes successfully even though the joined caller left.
 finish({installed:true,expiresAt:9e12,ready:true,busy:false,developerMode:true})
 await rejected;await renewal
 assert.equal(operationSignal.aborted,false);assert.equal(f.manager.status('01234567').phase,'ready')
})

test('runner recovery uses the saved device binding without signing or adopting other devices', async () => {
 const f=fixture({run:async(kind,payload)=>{
   assert.equal(kind,'device')
   assert.equal(payload.bundleId,f.binding.bundleId)
   return {ready:true,runnerBundleId:payload.bundleId}
 }})
 const signal=new AbortController().signal
 await assert.rejects(f.manager.recoverRunner('12345678',signal),/not-installed/)
 await f.manager.recoverRunner('01234567',signal)
 assert.deepEqual(f.calls,[['device','recover']])
})

test('preparation requested during recovery still checks the installed artifact and profile', async () => {
 let finishRecovery
 const f=fixture({run:async(_kind,request)=>{
   if(request.op==='recover') return new Promise(resolve=>{finishRecovery=resolve})
   return {installed:true,expiresAt:9e12,ready:true,busy:false,developerMode:true}
 }})
 const recovery=f.manager.recoverRunner('01234567',new AbortController().signal)
 const preparation=f.manager.prepare('01234567')
 finishRecovery({ready:true,runnerBundleId:f.binding.bundleId})
 await Promise.all([recovery,preparation])
 assert.deepEqual(f.calls.map(([,op])=>op),['recover','inspect'])
 assert.equal(f.manager.status('01234567').phase,'ready')
})

test('recovery preserves a busy result from the final reservation reinspection', async () => {
 const f=fixture({run:async(_kind,request)=>({ready:true,busy:true,runnerBundleId:request.bundleId})})
 await assert.rejects(f.manager.recoverRunner('01234567',new AbortController().signal),/busy/)
})

test('only confirmation for this device and inspection releases a busy session and prepares again', async () => {
 let busy = true, releases = 0
 const f = fixture({
   run: async () => ({ installed:true, ready:true, developerMode:true, expiresAt:9e12, busy }),
   release: async (udid, bundleId, observed) => {
     assert.equal(udid, '01234567')
     assert.equal(bundleId, f.binding.bundleId)
     assert.equal(observed.sessionId, 'session-123')
     releases++
     busy = false
   },
 })
 await f.manager.prepare('01234567', false)
 const {phase, releaseToken} = f.manager.status('01234567')
 assert.equal(phase, 'occupied')
 assert.ok(releaseToken)
 assert.equal(releases, 0)
 await f.manager.prepare('01234567', false)
 assert.equal(f.manager.status('01234567').releaseToken, releaseToken)
 await assert.rejects(f.manager.prepare('01234568', true, undefined, releaseToken), /session-changed/)
 await f.manager.prepare('01234567', true, undefined, releaseToken)
 assert.equal(releases, 1)
 assert.equal(f.manager.status('01234567').phase, 'ready')
 await assert.rejects(f.manager.prepare('01234567', true, undefined, releaseToken), /session-changed/)
 assert.equal(releases, 1)
})

test('late allocation contention replaces a ready state and offers release only on a bound iPhone', async () => {
 const f = fixture()
 await f.manager.prepare('01234567')
 const signal = new AbortController().signal
 await f.manager.inspectContendedRunner('01234567', signal)
 assert.equal(f.manager.status('01234567').phase, 'occupied')
 assert.ok(f.manager.status('01234567').releaseToken)
 await f.manager.inspectContendedRunner('01234568', signal)
 assert.equal(f.manager.status('01234568').phase, 'occupied')
 assert.equal(f.manager.status('01234568').releaseToken, undefined)
})

test('stalled cleanup offers a restart only for the same bound owner and confirmation', async () => {
 const signal = new AbortController().signal
 const observed = {runnerId:'runner-123',sessionId:'session-123'}
 const f = fixture({run: async (_kind, payload) => {
   if (payload.op === 'restart') {
     assert.equal(payload.bundleId, f.binding.bundleId)
     assert.equal(payload.runnerId, observed.runnerId)
     assert.equal(payload.sessionId, observed.sessionId)
   }
   return {installed:true,ready:true,expiresAt:9e12}
 }})
 assert.equal(await f.manager.offerStalledSession('01234568', observed, signal), false)
 assert.equal(await f.manager.offerStalledSession('01234567', {...observed,sessionId:'other'}, signal), false)
 assert.equal(await f.manager.offerStalledSession('01234567', observed, signal), true)
 assert.deepEqual(f.calls, [])
 const offer = f.manager.status('01234567')
 assert.equal(offer.phase,'stalled')
 await f.manager.prepare('01234567',true,signal,offer.releaseToken)
 assert.deepEqual(f.calls.map(c=>c[1]), ['restart','inspect'])
 assert.equal(f.manager.status('01234567').phase,'ready')
})

test('only an unchanged session surviving confirmed release triggers restart', async () => {
 for (const code of ['release-failed','session-changed','release-unavailable']) {
   let occupied=true
   const f=fixture({release:async()=>{throw Error(code)}, run:async (_kind,req)=>{
     if(req.op==='restart')occupied=false
     return {ready:true,installed:true,expiresAt:9e12,busy:occupied}
   }})
   await f.manager.prepare('01234567',false)
   const confirmed=f.manager.prepare('01234567',true,undefined,f.manager.status('01234567').releaseToken)
   if(code==='release-failed')await confirmed
   else await assert.rejects(confirmed)
   assert.equal(f.calls.some(c=>c[1]==='restart'),code==='release-failed')
 }
})

test('a confirmed restart that times out waiting for iPhone authorization still selects screenshot recovery', async () => {
 const f=fixture({run:async()=>{throw Error('start-timeout')}})
 const signal=new AbortController().signal
 await f.manager.offerStalledSession('01234567',{runnerId:'runner-123',sessionId:'session-123'},signal)
 await assert.rejects(f.manager.prepare('01234567',true,signal,f.manager.status('01234567').releaseToken),/start-timeout/)
 assert.equal(f.manager.status('01234567').resumeWithScreenshots,true)
})

test('failed team selection does not publish the new default to the next preparation', async () => {
  const f = fixture()
  const original = structuredClone(f.data)
  const inspected = []
  f.manager.adapter.run = async (_, request) => {
    if (request.op === 'account') return { authenticated: true, teams: [{ id: 'TEAM654321' }] }
    inspected.push(request.bundleId)
    return { installed: true, ready: true, expiresAt: 9e12 }
  }
  await f.manager.restore()
  f.manager.adapter.save = async () => { throw Error('write-failed') }
  await assert.rejects(f.manager.selectTeam('01234567', 'TEAM654321'), /write-failed/)
  await assert.rejects(f.manager.prepare('01234567'), /write-failed/)
  assert.deepEqual(f.data, original)
  assert.deepEqual(inspected, [f.binding.bundleId])
})

for (const replacing of [false, true]) test(`failed ${replacing ? 'replacement' : 'initial'} binding is rechecked before saving without another install`, async () => {
  const udid = '01234567'
  const f = fixture({ inspect: { expiresAt: 9e12 } })
  if (replacing) f.data.devices[udid] = { ...f.binding, revision: 'earlier' }
  else delete f.data.devices[udid]
  const original = structuredClone(f.data)
  let disk = JSON.stringify(f.data), writable = false
  f.manager.adapter.artifactVersion = async () => 'current'
  f.manager.adapter.save = async next => {
    assert.equal(JSON.stringify(f.data), disk)
    if (!writable && !next.devices[udid]?.installPending) throw Error('write-failed')
    disk = JSON.stringify(next)
  }
  await assert.rejects(f.manager.prepare(udid), /write-failed/)
  if (replacing) original.devices[udid].installPending = true
  assert.equal(JSON.stringify(f.data), JSON.stringify(original))
  assert.equal(f.manager.status(udid).error, 'binding-unconfirmed')
  assert.equal(f.manager.managed(udid), replacing)
  assert.deepEqual(JSON.parse(disk), original)
  const loaded = new IosProvisioning(f.manager.adapter, JSON.parse(disk), () => {})
  assert.equal(loaded.managed(udid), replacing)
  await loaded.renew([udid])
  if (replacing) await assert.rejects(loaded.prepare(udid, false), /binding-unconfirmed/)
  f.advance(16 * 60000)
  await f.manager.renew([udid])
  assert.deepEqual(f.calls.map(call => call[1]), ['inspect', 'install', 'inspect'])
  writable = true
  await f.manager.prepare(udid)
  assert.deepEqual(f.calls.map(call => call[1]), ['inspect', 'install', 'inspect', 'inspect'])
  assert.equal(JSON.parse(disk).devices[udid].revision, 'current')
  assert.equal(JSON.parse(disk).devices[udid].installPending, undefined)
  assert.equal(f.manager.managed(udid), true)
  assert.equal(new IosProvisioning(f.manager.adapter, JSON.parse(disk), () => {}).managed(udid), true)
})

test('renewal does not install when it cannot persist the pending state', async () => {
  const f = fixture({ inspect: { expiresAt: 1 } })
  const initial = structuredClone(f.data)
  f.manager.adapter.save = async () => { throw Error('read-only') }
  await assert.rejects(f.manager.prepare('01234567', false), /read-only/)
  assert.deepEqual(f.calls, [['device', 'inspect']])
  assert.deepEqual(f.data, initial)
})

test('cancellation while persisting the renewal guard restores the prior binding', async () => {
  const udid = '01234567', gate = Promise.withResolvers(), started = Promise.withResolvers()
  const f = fixture({ inspect: { expiresAt: 1 } })
  const before = JSON.stringify(f.data)
  let disk = before
  f.manager.adapter.save = async next => {
    if (next.devices[udid].installPending) {
      started.resolve()
      await gate.promise
    }
    disk = JSON.stringify(next)
  }
  const attempt = f.manager.prepare(udid, false)
  await started.promise
  f.manager.cancel(udid)
  gate.resolve()
  await assert.rejects(attempt, { name: 'AbortError' })
  assert.deepEqual(f.calls, [['device', 'inspect']])
  assert.equal(disk, before)
  assert.equal(JSON.stringify(f.data), before)
})

test('a busy install-ready check allows automatic renewal after backoff', async () => {
  const udid = '01234567'
  let busy = true, installed = false
  const f = fixture({ run: async (_kind, request, emit) => {
    if (request.op === 'inspect') return { installed: true, expiresAt: installed ? 9e12 : 1, ready: true }
    assert.equal(f.saved().devices[udid].installPending, true)
    emit({ event: 'phase', phase: 'installing' })
    if (busy) throw Error('busy')
    emit({ event: 'install-authorized' })
    installed = true
  } })
  await f.manager.renew([udid])
  assert.equal(f.manager.status(udid).error, 'busy')
  assert.equal(f.saved().devices[udid].installPending, undefined)
  busy = false
  f.advance(16 * 60000)
  await f.manager.renew([udid])
  assert.deepEqual(f.calls.map(([, op]) => op), ['inspect', 'install', 'inspect', 'install', 'inspect'])
  assert.equal(f.manager.status(udid).phase, 'ready')
  assert.equal(f.saved().devices[udid].installPending, undefined)
})

for (const [code, authorized] of [
  ['team-unavailable', false], ['certificate-limit', false], ['cancelled', false],
  ['cancelled', true], ['timeout', true], ['auth-required', true],
]) {
  test(`${code} ${authorized ? 'after' : 'before'} install permission ${authorized ? 'keeps' : 'clears'} the new pending flag`, async () => {
    const udid = '01234567'
    const f = fixture({ run: async (_kind, request, emit) => {
      if (request.op === 'inspect') return { installed: true, expiresAt: 1, ready: true }
      if (authorized) emit({ event: 'install-authorized' })
      if (code === 'cancelled') f.manager.cancel(udid)
      throw Error(code)
    } })
    await assert.rejects(f.manager.prepare(udid), { message: code })
    assert.equal(f.saved().devices[udid].installPending, authorized ? true : undefined)
    assert.equal(JSON.stringify(f.data), JSON.stringify(f.saved()))
    if (authorized) await assert.rejects(f.manager.prepare(udid, false), /binding-unconfirmed/)
  })
}

test('a failed manual retry before permission preserves an earlier pending installation', async () => {
  const udid = '01234567'
  const f = fixture({ run: async (_kind, request) => {
    if (request.op === 'inspect') return { installed: false }
    throw Error('busy')
  } })
  f.data.devices[udid] = { ...f.binding, installPending: true }
  await assert.rejects(f.manager.prepare(udid), /busy/)
  assert.equal(f.saved(), undefined)
  await assert.rejects(f.manager.prepare(udid, false), /binding-unconfirmed/)
})
