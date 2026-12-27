const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-automation.cjs')
test('Android adapter retains the selected backend and translates named keys',async()=>{
 const {androidInput}=load('src/main/automation/adapters/android.ts');const sent=[];const b=androidInput(async value=>sent.push(value));const signal=new AbortController().signal
 await b.touch('down',0.25,0.5,signal);await b.key('home',signal)
 assert.deepEqual(sent,[{type:'touch',action:'down',x:0.25,y:0.5},{type:'key',keyCode:3}])
})
test('lost Android attachments stop input before dispatch and revoke retry eligibility', async () => {
  const targets = load('src/main/lib/devices/androidTarget.ts')
  const { androidInput } = load('src/main/automation/adapters/android.ts', {
    '../../lib/devices/androidTarget': targets,
  })
  const signal = new AbortController().signal
  const input = androidInput(async () => { throw new targets.AndroidConnectionChanged() })
  for (const action of [
    () => input.text('test', signal), () => input.key('home', signal),
    () => input.touch('down', .25, .5, signal), () => input.scroll(.25, .5, 0, 1, signal),
  ]) await assert.rejects(action(), { code: 'NOT_FOUND', outcome: 'not-started' })
  const transient = Error('read unavailable')
  await assert.rejects(androidInput(async () => { throw transient }).key('home', signal), error => error === transient)
})
test('Harmony adapter maps normalized canvas coordinates to queried display pixels and retains release obligations',async()=>{
 const {harmonyInput}=load('src/main/automation/adapters/harmony.ts');const calls=[];const lease={driver:{touchDown:async(x,y,dispatch)=>{dispatch();calls.push(['down',x,y])},touchMove:async()=>{},touchUp:async(x,y)=>calls.push(['up',x,y])}}
 const b=harmonyInput(lease,{width:1000,height:2000},{text:async()=>{},key:async()=>{}});const signal=new AbortController().signal
 await b.touch('down',.25,.5,signal);assert.deepEqual(lease.touch,{x:250,y:1000})
 await b.touch('up',.25,.5,signal);assert.equal(lease.touch,undefined);assert.deepEqual(calls,[['down',250,1000],['up',250,1000]])
 lease.driver.touchUp=async()=>{throw Error('unknown')};await b.touch('down',.25,.5,signal);await assert.rejects(b.touch('up',.25,.5,signal));assert.ok(lease.touch)
})
test('Harmony refuses mismatched canvas orientation and rechecks display before later moves',async()=>{
 const {harmonyInput}=load('src/main/automation/adapters/harmony.ts');let size={width:1000,height:2000};const calls=[]
 const lease={driver:{touchDown:async(x,y,dispatch)=>{dispatch();calls.push('down')},touchMove:async()=>calls.push('move'),touchUp:async()=>calls.push('up')}}
 const send={text:async()=>{},key:async()=>{},size:async()=>size},signal=new AbortController().signal
 assert.throws(()=>harmonyInput(lease,size,send,{width:200,height:100}),{code:'UNAVAILABLE'})
 const b=harmonyInput(lease,size,send,{width:100,height:200});await b.touch('down',.25,.5,signal)
 size={width:2000,height:1000};await assert.rejects(b.touch('move',.25,.5,signal),{code:'UNAVAILABLE'})
 await b.touch('up',.25,.5,signal);assert.deepEqual(calls,['down','up'])
})

test('Harmony checks the original lease after opening the control connection', async () => {
  const { harmonyInput } = load('src/main/automation/adapters/harmony.ts')
  const gate = Promise.withResolvers(), owner = new AbortController(), sent = []
  const lease = { driver: {
    async touchDown(x, y, dispatch) { await gate.promise; dispatch(); sent.push('down') },
    async touchUp() { sent.push('up') },
  } }
  const backend = harmonyInput(lease, { width: 1000, height: 2000 }, {})
  const press = backend.touch('down', 0.25, 0.5, owner.signal)
  owner.abort(Error('released'))
  gate.resolve()
  await assert.rejects(press, /released/)
  await backend.touch('up', 0.25, 0.5, new AbortController().signal)
  assert.equal(lease.touch, undefined)
  assert.deepEqual(sent, [])
})
