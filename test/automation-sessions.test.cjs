const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const target = { key:'android:a', name:'A', platform:'android', state:'ready' }
const context = clientId => ({clientId,deadline:Date.now()+1000,signal:new AbortController().signal})
function fixture() {
 const { AutomationSessions }=load('src/main/automation/sessions.ts')
 const registry=new AutomationSessions('instance-test'); let closed=0,hidden=0,shown=0
 const controls={close:async()=>{closed++},hide:()=>{hidden++},show:()=>{shown++}}
 const open=async()=>{registry.register(target,controls,false)}
 return { registry,controls,open,counts:()=>({closed,hidden,shown}) }
}
test('window existence does not imply a running session; frames advance state and revision',async()=>{
 const f=fixture(); const started=await f.registry.start(target,context('a'),f.open)
 assert.equal(started.state,'starting')
 f.registry.setState(started.sessionId,'running')
 assert.equal(f.registry.get(started.sessionId).state,'running')
 assert.ok(f.registry.get(started.sessionId).revision>started.revision)
})
test('same-client concurrent starts share one lease and different clients share one backend',async()=>{
 const f=fixture();let opens=0
 const open=async()=>{opens++;await Promise.resolve();await f.open()}
 const [a,a2,b]=await Promise.all([f.registry.start(target,context('a'),open),f.registry.start(target,context('a'),open),f.registry.start(target,context('b'),open)])
 assert.equal(opens,1);assert.equal(a.leaseId,a2.leaseId);assert.notEqual(a.leaseId,b.leaseId);assert.equal(a.sessionId,b.sessionId)
 assert.deepEqual(f.registry.leases('a').map(x=>x.leaseId),[a.leaseId])
 await assert.rejects(f.registry.release(a.sessionId,a.leaseId,context('b')),{code:'UNAUTHORIZED'})
})
test('releasing one owner keeps the backend and releasing the last owner closes exactly once',async()=>{
 const f=fixture(); const a=await f.registry.start(target,context('a'),f.open);const b=await f.registry.start(target,context('b'),f.open)
 await f.registry.release(a.sessionId,a.leaseId,context('a'));assert.equal(f.counts().closed,0)
 await f.registry.release(b.sessionId,b.leaseId,context('b'));assert.equal(f.counts().closed,1)
 await f.registry.release(b.sessionId,b.leaseId,context('b'));assert.equal(f.counts().closed,1)
 assert.equal(f.registry.get(a.sessionId).state,'stopped')
 assert.equal(f.registry.leases('a').length,0)
})
test('GUI close hides a leased window and re-opening reclaims its GUI owner',async()=>{
 const f=fixture();const id=f.registry.register(target,f.controls,true)
 const a=await f.registry.start(target,context('a'),f.open)
 assert.equal(a.sessionId,id)
 assert.equal(f.registry.releaseGui(id),true);assert.equal(f.counts().hidden,1)
 f.registry.claimGui(id);assert.equal(f.counts().shown,1)
 await f.registry.release(id,a.leaseId,context('a'));assert.equal(f.counts().closed,0)
 assert.equal(f.registry.releaseGui(id),false)
 f.registry.closed(id);assert.equal(f.registry.get(id).state,'stopped')
})
test('failed backend cleanup retains lease for explicit retry instead of reporting stopped',async()=>{
 const f=fixture();let fail=true
 const open=async()=>f.registry.register(target,{...f.controls,close:async()=>{if(fail)throw Error('transport failure')}},false)
 const a=await f.registry.start(target,context('a'),open)
 await assert.rejects(f.registry.release(a.sessionId,a.leaseId,context('a')),{code:'OUTCOME_UNKNOWN'})
 assert.equal(f.registry.get(a.sessionId).state,'error');assert.equal(f.registry.leases('a').length,1)
 fail=false;await f.registry.release(a.sessionId,a.leaseId,context('a'));assert.equal(f.registry.get(a.sessionId).state,'stopped')
})
test('a rejected close keeps release authority but cannot grant use or accept late presentation', async () => {
  const f = fixture()
  let closes = 0
  f.controls.close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  const owner = context('a')
  const { sessionId, leaseId } = await f.registry.start(target, owner, f.open)
  const { inputSignal } = f.registry.requireLease(sessionId, owner.clientId)
  await assert.rejects(f.registry.releaseLease(leaseId, owner), { code: 'OUTCOME_UNKNOWN' })
  assert.equal(inputSignal.aborted, true)
  const failed = f.registry.get(sessionId)
  assert.equal(failed.state, 'error')
  assert.equal(f.registry.inUse(sessionId), false)
  assert.equal(f.registry.hasLeases(sessionId), false)
  for (const state of ['starting', 'running', 'disconnected']) f.registry.setState(sessionId, state)
  assert.deepEqual(f.registry.get(sessionId), failed)
  assert.throws(() => f.registry.requireLease(sessionId, owner.clientId), { code: 'UNAVAILABLE' })
  assert.throws(() => f.registry.claimGui(sessionId), { code: 'UNAVAILABLE' })
  for (const client of [owner, context('b')]) {
    await assert.rejects(f.registry.start(target, client, f.open), { code: 'BUSY' })
  }
  assert.equal(closes, 1)
  assert.equal(f.registry.leases(owner.clientId)[0].leaseId, leaseId)
  await f.registry.releaseLease(leaseId, owner)
  assert.equal(closes, 2)
  const next = await f.registry.start(target, owner, f.open)
  assert.notEqual(next.leaseId, leaseId)
  assert.equal(f.registry.inUse(next.sessionId), true)
  assert.equal(f.registry.requireLease(next.sessionId, owner.clientId).inputSignal.aborted, false)
})
test('a cancelled opener with failed cleanup cannot be adopted by another start', async () => {
  const f = fixture()
  let closes = 0
  f.controls.close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  const cancel = new AbortController()
  await assert.rejects(f.registry.start(target, { ...context('a'), signal: cancel.signal }, async () => {
    await f.open()
    cancel.abort()
  }), { code: 'CANCELLED' })
  const id = f.registry.forDevice(target.key)
  assert.equal(f.registry.get(id).state, 'error')
  await assert.rejects(f.registry.start(target, context('b'), f.open), { code: 'BUSY' })
  assert.equal(closes, 1)
  await f.registry.terminate(id)
  assert.equal(f.registry.get(id).state, 'stopped')
})
test('manual takeover does not return the interrupted workflow lease to a later start', async () => {
  const f = fixture()
  const workflow = context('phone.workflow.00000000-0000-4000-8000-000000000001')
  const id = f.registry.register(target, f.controls)
  const first = await f.registry.start(target, workflow, f.open)
  f.registry.manualInput(target.key)
  await assert.rejects(f.registry.start(target, workflow, f.open), { code: 'CANCELLED' })
  assert.equal(f.registry.hasGui(id), true)
  await f.registry.releaseLease(first.leaseId, workflow)
  assert.notEqual((await f.registry.start(target, workflow, f.open)).leaseId, first.leaseId)
})
test('pending workflow cleanup keeps the original release authority without reserving input', async () => {
  const { createPhoneIdentity } = load('src/automation/clientIdentity.ts')
  const f = fixture()
  let closes = 0
  f.controls.close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  const workflow = { ...context(''), ...createPhoneIdentity('workflow') }
  const interactive = { ...context(''), ...createPhoneIdentity('interactive') }
  const { sessionId, leaseId } = await f.registry.start(target, workflow, f.open)
  const signal = f.registry.assertInputOwner(target.key, workflow)
  assert.throws(() => f.registry.assertInputOwner(target.key, interactive), { code: 'BUSY' })
  await assert.rejects(f.registry.releaseLease(leaseId, workflow), { code: 'OUTCOME_UNKNOWN' })
  assert.equal(signal.aborted, true)
  assert.equal(f.registry.inUse(sessionId), false)
  assert.equal(f.registry.hasLeases(sessionId), false)
  assert.deepEqual(f.registry.leases(workflow.clientId), [{ deviceKey: target.key, sessionId, leaseId }])
  assert.throws(() => f.registry.assertInputOwner(target.key, workflow), { code: 'CANCELLED' })
  assert.equal(f.registry.assertInputOwner(target.key, interactive), undefined)
  assert.throws(() => f.registry.requireLease(sessionId, workflow.clientId), { code: 'UNAVAILABLE' })
  await assert.rejects(f.registry.start(target, interactive, f.open), { code: 'BUSY' })
  await assert.rejects(f.registry.releaseLease(leaseId, interactive), { code: 'NOT_FOUND' })
  // The idle reaper retries with the original client ID and a fresh deadline.
  await f.registry.releaseLease(leaseId, context(workflow.clientId))
  assert.equal(closes, 2)
  assert.equal(f.registry.get(sessionId).state, 'stopped')
  assert.deepEqual(f.registry.leases(workflow.clientId), [])
})
test('old-instance sessions and unowned actions fail; cancelled start cleans an unclaimed window',async()=>{
 const f=fixture();assert.throws(()=>f.registry.get('old-instance:session'),{code:'NOT_FOUND'})
 const abort=new AbortController();const ctx={...context('a'),signal:abort.signal}
 await assert.rejects(f.registry.start(target,ctx,async()=>{await f.open();abort.abort()}),{code:'CANCELLED'})
 assert.equal(f.counts().closed,1)
 const a=await f.registry.start(target,context('a'),f.open)
 assert.throws(()=>f.registry.requireLease(a.sessionId,'b'),{code:'UNAUTHORIZED'})
})
test('waiting observes real transitions and respects cancellation',async()=>{
 const f=fixture();const a=await f.registry.start(target,context('a'),f.open)
 const waiting=f.registry.wait(a.sessionId,'running',context('a'))
 f.registry.setState(a.sessionId,'running');assert.equal((await waiting).state,'running')
 const abort=new AbortController();const pending=f.registry.wait(a.sessionId,'stopped',{...context('a'),signal:abort.signal});abort.abort()
 await assert.rejects(pending,{code:'CANCELLED'})
})
test('cancelling the first opener does not close a concurrent successful claimant',async()=>{
 const f=fixture();const abort=new AbortController();let proceed
 const gate=new Promise(resolve=>{proceed=resolve})
 const open=async()=>{await gate;await f.open();abort.abort()}
 const first=f.registry.start(target,{...context('first'),signal:abort.signal},open)
 const second=f.registry.start(target,context('second'),open)
 proceed()
 await assert.rejects(first,{code:'CANCELLED'})
 const acquired=await second
 assert.equal(f.registry.get(acquired.sessionId).state,'starting')
 assert.equal(f.counts().closed,0)
})
test('stopped sessions remain queryable for five minutes then expire',async()=>{
 const {AutomationSessions}=load('src/main/automation/sessions.ts');let now=1000
 const registry=new AutomationSessions('test',()=>now)
 const id=registry.register(target,{close:async()=>{},hide(){},show(){}},true)
 registry.closed(id);now+=299999;assert.equal(registry.get(id).state,'stopped')
 now++;assert.throws(()=>registry.get(id),{code:'NOT_FOUND'})
})
test('unconfirmed cleanup returns within its budget, retains lease and closes on late confirmation',async()=>{
 const {AutomationSessions}=load('src/main/automation/sessions.ts');const sessions=new AutomationSessions('i',Date.now,20);let finish,id
 const result=await sessions.start(target,context('a'),async()=>{id=sessions.register(target,{hide(){},show(){},close:()=>new Promise(r=>{finish=r})},false)})
 await assert.rejects(sessions.release(id,result.leaseId,context('a')),{code:'OUTCOME_UNKNOWN'})
 assert.equal(sessions.get(id).state,'error');assert.equal(sessions.leases('a').length,1)
 finish();await new Promise(setImmediate);assert.equal(sessions.get(id).state,'stopped')
})
test('releasing an old lease after reacquisition stays idempotent without releasing the new owner',async()=>{
 const {AutomationSessions}=load('src/main/automation/sessions.ts');let now=1000,closes=0
 const sessions=new AutomationSessions('review',()=>now)
 sessions.register(target,{close:async()=>{closes++},hide(){},show(){}},true)
 const first=await sessions.start(target,context('a'),async()=>{})
 await sessions.releaseLease(first.leaseId,context('a'))
 const next=await sessions.start(target,context('a'),async()=>{})
 assert.notEqual(first.leaseId,next.leaseId)
 now+=299999
 await sessions.release(first.sessionId,first.leaseId,context('a'))
 await sessions.releaseLease(first.leaseId,context('a'))
 assert.deepEqual(sessions.leases('a').map(x=>x.leaseId),[next.leaseId]);assert.equal(closes,0)
 await assert.rejects(sessions.release(first.sessionId,first.leaseId,context('b')),{code:'UNAUTHORIZED'})
 now++;await assert.rejects(sessions.releaseLease(first.leaseId,context('a')),{code:'NOT_FOUND'})
 assert.equal(sessions.requireLease(next.sessionId,'a').sessionId,next.sessionId)
})
test('timed-out cleanup keeps the session unavailable until backend close actually settles',async()=>{
 const {AutomationSessions}=load('src/main/automation/sessions.ts')
 const sessions=new AutomationSessions('review',Date.now,10);let finish,closes=0,shown=0
 const first=await sessions.start(target,context('a'),async()=>sessions.register(target,{hide(){},show(){shown++},close(){closes++;return new Promise(resolve=>{finish=resolve})}},false))
 await assert.rejects(sessions.release(first.sessionId,first.leaseId,context('a')),{code:'OUTCOME_UNKNOWN'})
 await assert.rejects(sessions.start(target,context('b'),async()=>assert.fail('must not open twice')),{code:'BUSY'})
 assert.throws(()=>sessions.claimGui(first.sessionId),{code:'UNAVAILABLE'})
 assert.throws(()=>sessions.requireLease(first.sessionId,'a'),{code:'UNAVAILABLE'})
 assert.equal(sessions.leases('b').length,0);assert.equal(shown,0);assert.equal(closes,1)
 const retry=sessions.release(first.sessionId,first.leaseId,context('a'))
 finish();await retry
 assert.equal(sessions.get(first.sessionId).state,'stopped');assert.equal(closes,1)
})

test('a live GUI-owned session evicts inactive clients after their retry window', async () => {
 const { AutomationSessions } = load('src/main/automation/sessions.ts')
 let time = 0
 const sessions = new AutomationSessions('test', () => time)
 sessions.register(target, { close: async () => {}, hide() {}, show() {} }, true)
 const owner = context('temporary-client')
 const lease = await sessions.start(target, owner, () => assert.fail('already open'))
 await sessions.releaseLease(lease.leaseId, owner)
 time = 299999
 await sessions.releaseLease(lease.leaseId, owner)
 time = 300000
 await assert.rejects(sessions.releaseLease(lease.leaseId, owner), { code: 'NOT_FOUND' })
 assert.equal(sessions.get(lease.sessionId).state, 'starting')
})

test('only Harmony grants time for guarded JPEG confirmation and still enforces a deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { AutomationSessions } = load('src/main/automation/sessions.ts')
  for (const platform of ['android', 'ios', 'harmony']) {
    const sessions = new AutomationSessions('budget')
    const phone = { ...target, platform }
    const close = Promise.withResolvers()
    const owner = context('owner')
    const lease = await sessions.start(phone, owner, async () => {
      sessions.register(phone, { close: () => close.promise, hide() {}, show() {} }, false)
    })
    const failed = assert.rejects(sessions.releaseLease(lease.leaseId, owner), { code: 'OUTCOME_UNKNOWN' })
    t.mock.timers.tick(5000)
    await new Promise(resolve => setImmediate(resolve))
    if (platform === 'harmony') {
      assert.equal(sessions.get(lease.sessionId).state, 'stopping')
      t.mock.timers.tick(10000)
    } else {
      assert.equal(sessions.get(lease.sessionId).state, 'error')
    }
    await failed
    assert.equal(sessions.leases('owner').length, 1)
    close.resolve()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(sessions.get(lease.sessionId).state, 'stopped')
  }
})
